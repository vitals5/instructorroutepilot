import { randomUUID } from 'node:crypto';
import { generateVAPIDKeys } from 'web-push';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

process.env.JWT_SECRET = 'test-jwt-secret-min-32-chars-operational-v218!!';
process.env.SETTINGS_MASTER_KEY = 'test-master-key-min-32-chars-operational-v218!!';
process.env.FRONTEND_URL = 'https://instructorroutepilot.vs-net.uk';

const TEST_VAPID = generateVAPIDKeys();
process.env.VAPID_PUBLIC_KEY = TEST_VAPID.publicKey;
process.env.VAPID_PRIVATE_KEY = TEST_VAPID.privateKey;
process.env.VAPID_SUBJECT = 'mailto:instructorroutepilot@vs-net.de';

const SCHOOL_ID = 'aaaa1111-1111-4111-8111-111111111111';
const ADMIN_ID = '11111111-1111-4111-8111-111111111111';
const INSTR_A_ID = '22222222-2222-4222-8222-222222222222';
const INSTR_B_ID = '33333333-3333-4333-8333-333333333333';
const DISP_ID = '44444444-4444-4444-8444-444444444444';
const STU_1_ID = '55555555-5555-4555-8555-555555555555';
const STU_2_ID = '66666666-6666-4666-8666-666666666666';
const STU_A_ID = '77777777-7777-4777-8777-777777777777';
const BRANCH_1_ID = '88888888-8888-4888-8888-888888888888';
const VEH_CAR_ID = '99999999-9999-4999-8999-999999999991';
const VEH_AUTO_ID = '99999999-9999-4999-8999-999999999992';
const VEH_MOTO_ID = '99999999-9999-4999-8999-999999999993';
const VEH_TRAILER_ID = '99999999-9999-4999-8999-999999999994';

const { sentPushSpy, sentReminderMailSpy } = vi.hoisted(() => ({
  sentPushSpy: vi.fn(async () => ({ statusCode: 201 })),
  sentReminderMailSpy: vi.fn(async (_params: Record<string, unknown>) => undefined),
}));

interface MemDb {
  school: Record<string, unknown>;
  users: Record<string, unknown>[];
  branches: Record<string, unknown>[];
  vehicles: Record<string, unknown>[];
  rides: Record<string, unknown>[];
  availabilities: Record<string, unknown>[];
  workRules: Record<string, unknown>[];
  blockedPeriods: Record<string, unknown>[];
  vehicleBlockedPeriods: Record<string, unknown>[];
  vehicleAvailabilityRules: Record<string, unknown>[];
  scheduleTimeBlocks: Record<string, unknown>[];
  notificationJobs: Record<string, unknown>[];
  pushSubscriptions: Record<string, unknown>[];
}

const memDb: MemDb = {
  school: {},
  users: [],
  branches: [],
  vehicles: [],
  rides: [],
  availabilities: [],
  workRules: [],
  blockedPeriods: [],
  vehicleBlockedPeriods: [],
  vehicleAvailabilityRules: [],
  scheduleTimeBlocks: [],
  notificationJobs: [],
  pushSubscriptions: [],
};

function resetMemDb(): void {
  sentPushSpy.mockClear();
  sentReminderMailSpy.mockClear();
  memDb.school = {
    id: SCHOOL_ID,
    name: 'Fahrschule RoutePilot Test',
    address: 'Theresienplatz 1, 94315 Straubing',
    dpa_accepted_at: new Date(),
    dpa_version: '1.0',
    created_at: new Date(),
    enforce_fahrlg_limit: true,
    max_daily_practical_minutes: 495,
    fahrlg_enforcement_mode: 'strict_block',
    count_practical_exams_in_495_limit: true,
    mandatory_break_after_minutes: 360,
    mandatory_break_duration_minutes: 30,
    mandatory_break_long_after_minutes: 540,
    mandatory_break_long_duration_minutes: 45,
    night_ride_rule_mode: 'after_civil_dusk',
    night_ride_offset_minutes: 0,
    reminder_24h_default_enabled: true,
    reminder_2h_default_enabled: false,
  };
  memDb.branches = [
    {
      id: BRANCH_1_ID,
      school_id: SCHOOL_ID,
      instructor_id: INSTR_A_ID,
      name: 'Filiale Straubing Süd',
      street: 'Passauer Str. 20',
      postal_code: '94315',
      city: 'Straubing',
      lat: 48.875,
      lng: 12.58,
      color: '#0f766e',
      is_default_start: true,
      is_default_end: true,
      is_active: true,
    },
  ];
  memDb.users = [
    {
      id: ADMIN_ID,
      school_id: SCHOOL_ID,
      email: 'admin@fahrschule.de',
      role: 'school_admin',
      full_name: 'Admin Leitung',
      is_active: true,
      email_verified: true,
      admin_approved: true,
      account_status: 'active',
      home_street: 'Stadtgraben 1',
      home_postal_code: '94315',
      home_city: 'Straubing',
      home_lat: 48.882,
      home_lng: 12.573,
      reminders_master_enabled: true,
      reminder_offset_hours: 12,
      notify_on_student_cancel: true,
      min_cancel_notice_hours: 24,
      notify_student_on_lesson_created: false,
    },
    {
      id: INSTR_A_ID,
      school_id: SCHOOL_ID,
      email: 'max@fahrschule.de',
      role: 'instructor',
      full_name: 'Max Fahrlehrer',
      is_active: true,
      email_verified: true,
      admin_approved: true,
      account_status: 'active',
      home_street: 'Heimweg 5',
      home_postal_code: '94315',
      home_city: 'Straubing',
      home_lat: 48.889,
      home_lng: 12.56,
      reminders_master_enabled: true,
      reminder_offset_hours: 12,
      notify_on_student_cancel: true,
      min_cancel_notice_hours: 24,
      notify_student_on_lesson_created: false,
      end_of_day_anchor_enabled: true,
      end_of_day_anchor_type: 'instructor_home',
      end_of_day_anchor_branch_id: null,
      end_of_day_anchor_address: null,
      end_of_day_anchor_lat: null,
      end_of_day_anchor_lng: null,
      end_of_day_weight: 'high',
    },
    {
      id: INSTR_B_ID,
      school_id: SCHOOL_ID,
      email: 'anna@fahrschule.de',
      role: 'instructor',
      full_name: 'Anna Kollegin',
      is_active: true,
      email_verified: true,
      admin_approved: true,
      account_status: 'active',
      home_street: 'Nordstr. 3',
      home_postal_code: '94315',
      home_city: 'Straubing',
      home_lat: 48.884,
      home_lng: 12.579,
      reminders_master_enabled: true,
      reminder_offset_hours: 12,
      notify_on_student_cancel: true,
      min_cancel_notice_hours: 24,
      notify_student_on_lesson_created: false,
      end_of_day_anchor_enabled: true,
      end_of_day_anchor_type: 'branch',
      end_of_day_anchor_branch_id: BRANCH_1_ID,
      end_of_day_weight: 'medium',
    },
    {
      id: DISP_ID,
      school_id: SCHOOL_ID,
      email: 'buero@fahrschule.de',
      role: 'dispatcher',
      full_name: 'Büro Zuteilung',
      is_active: true,
      email_verified: true,
      admin_approved: true,
      account_status: 'active',
    },
    {
      id: STU_1_ID,
      school_id: SCHOOL_ID,
      instructor_id: INSTR_A_ID,
      primary_instructor_id: INSTR_A_ID,
      email: 'tim@schueler.de',
      role: 'student',
      full_name: 'Tim Schüler',
      short_code: 'TS',
      phone: '0171111111',
      home_street: 'Bahnhofstr. 10',
      home_postal_code: '94315',
      home_city: 'Straubing',
      home_lat: 48.878,
      home_lng: 12.576,
      default_branch_id: BRANCH_1_ID,
      license_class: 'B',
      completed_lessons_count: 2,
      desired_lessons_per_week: 2,
      lesson_duration_min: 90,
      student_status: 'active',
      training_status: 'active',
      is_active: true,
      email_verified: true,
      admin_approved: true,
      account_status: 'active',
      reminder_emails_enabled: true,
      reminder_24h_enabled: true,
      reminder_2h_enabled: true,
      reminder_push_enabled: true,
    },
    {
      id: STU_A_ID,
      school_id: SCHOOL_ID,
      instructor_id: INSTR_A_ID,
      primary_instructor_id: INSTR_A_ID,
      email: 'lisa.moto@schueler.de',
      role: 'student',
      full_name: 'Lisa Motorrad',
      short_code: 'LM',
      home_street: 'Ringstr. 12',
      home_postal_code: '94315',
      home_city: 'Straubing',
      home_lat: 48.881,
      home_lng: 12.572,
      default_branch_id: BRANCH_1_ID,
      license_class: 'A',
      completed_lessons_count: 0,
      desired_lessons_per_week: 1,
      lesson_duration_min: 90,
      student_status: 'active',
      training_status: 'active',
      is_active: true,
      email_verified: true,
      admin_approved: true,
      account_status: 'active',
      reminder_emails_enabled: true,
      reminder_24h_enabled: true,
      reminder_2h_enabled: false,
      reminder_push_enabled: true,
    },
  ];
  memDb.vehicles = [
    {
      id: VEH_CAR_ID,
      school_id: SCHOOL_ID,
      instructor_id: INSTR_A_ID,
      default_instructor_id: INSTR_A_ID,
      code: 'SR-SCHALTER 1',
      label: 'VW Golf 8 Schalter',
      vehicle_type: 'car_manual',
      transmission: 'manual',
      compatible_classes: ['B', 'B197', 'BE'],
      home_location: 'Filiale Straubing Süd',
      home_branch_id: BRANCH_1_ID,
      used_privately: false,
      is_default_for_transmission: true,
      is_active: true,
      color: '#0f766e',
      availability_mode: 'unrestricted',
      requires_paired_vehicle: false,
      paired_vehicle_category: null,
      paired_vehicle_id: null,
    },
    {
      id: VEH_AUTO_ID,
      school_id: SCHOOL_ID,
      instructor_id: INSTR_A_ID,
      default_instructor_id: INSTR_B_ID,
      code: 'SR-AUTO 2',
      label: 'VW ID.3 Automatik',
      vehicle_type: 'car_automatic',
      transmission: 'automatic',
      compatible_classes: ['B78', 'B197', 'BE'],
      home_location: 'Filiale Straubing Süd',
      home_branch_id: BRANCH_1_ID,
      used_privately: false,
      is_default_for_transmission: true,
      is_active: true,
      color: '#2563eb',
      availability_mode: 'unrestricted',
      requires_paired_vehicle: false,
      paired_vehicle_category: null,
      paired_vehicle_id: null,
    },
    {
      id: VEH_MOTO_ID,
      school_id: SCHOOL_ID,
      instructor_id: INSTR_A_ID,
      default_instructor_id: INSTR_A_ID,
      code: 'SR-MOTO 1',
      label: 'BMW F800R',
      vehicle_type: 'motorcycle',
      transmission: 'manual',
      compatible_classes: ['A', 'A2', 'A1', 'AM'],
      home_location: 'Filiale Straubing Süd',
      home_branch_id: BRANCH_1_ID,
      used_privately: false,
      is_default_for_transmission: false,
      is_active: true,
      color: '#d97706',
      availability_mode: 'unrestricted',
      requires_paired_vehicle: true,
      paired_vehicle_category: 'car_manual',
      paired_vehicle_id: VEH_CAR_ID,
    },
  ];
  memDb.rides = [];
  memDb.availabilities = [
    {
      id: randomUUID(),
      student_id: STU_1_ID,
      day_of_week: 2,
      specific_date: '2026-12-15',
      start_time: '09:00',
      end_time: '12:00',
      is_exclusion: false,
    },
  ];
  memDb.workRules = [
    {
      instructor_id: INSTR_A_ID,
      active_days: [1, 2, 3, 4, 5],
      start_time: '08:00',
      end_time: '18:00',
      buffer_minutes: 15,
      vehicle_switch_buffer_minutes: 30,
      default_lesson_duration_min: 90,
      enable_external_routing: false,
    },
    {
      instructor_id: INSTR_B_ID,
      active_days: [1, 2, 3, 4, 5],
      start_time: '08:00',
      end_time: '18:00',
      buffer_minutes: 15,
      vehicle_switch_buffer_minutes: 30,
      default_lesson_duration_min: 90,
      enable_external_routing: false,
    },
  ];
  memDb.blockedPeriods = [];
  memDb.vehicleBlockedPeriods = [];
  memDb.vehicleAvailabilityRules = [];
  memDb.scheduleTimeBlocks = [];
  memDb.notificationJobs = [];
  memDb.pushSubscriptions = [];
}

function runQuery(rawSql: string, params: unknown[] = []): { rows: Record<string, unknown>[]; rowCount: number } {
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
      rows: u ? [{ ...u, school_name: memDb.school.name, session_version: 1 }] : [],
      rowCount: u ? 1 : 0,
    };
  }

  if (sql.includes('FROM driving_schools') && sql.startsWith('SELECT')) {
    return {
      rows: String(params[0]) === SCHOOL_ID ? [{ ...memDb.school }] : [],
      rowCount: String(params[0]) === SCHOOL_ID ? 1 : 0,
    };
  }

  if (sql.startsWith('UPDATE driving_schools SET night_ride_rule_mode')) {
    memDb.school.night_ride_rule_mode = params[0];
    memDb.school.night_ride_offset_minutes = params[1];
    return { rows: [], rowCount: 1 };
  }

  if (sql.startsWith('UPDATE driving_schools SET reminder_24h_default_enabled')) {
    memDb.school.reminder_24h_default_enabled = params[0];
    memDb.school.reminder_2h_default_enabled = params[1];
    return { rows: [], rowCount: 1 };
  }

  if (sql.startsWith('SELECT u.*, (SELECT name FROM driving_schools') || (sql.includes('FROM users') && sql.includes('WHERE id = $1') && sql.includes('school_id'))) {
    const id = String(params[0]);
    const u = memDb.users.find((x) => x.id === id);
    return { rows: u ? [{ ...u }] : [], rowCount: u ? 1 : 0 };
  }

  if (sql.includes('FROM users') && sql.includes("role IN ('school_admin', 'instructor')") && sql.includes('school_id')) {
    const staff = memDb.users.filter(
      (u) => u.school_id === String(params[0]) && (u.role === 'school_admin' || u.role === 'instructor'),
    );
    return { rows: staff.map((s) => ({ ...s, current_status: 'active', favorite_students_count: 0 })), rowCount: staff.length };
  }

  if (sql.includes('FROM users') && sql.includes('role = \'student\'') && sql.includes('school_id')) {
    const stus = memDb.users.filter((u) => u.school_id === String(params[0]) && u.role === 'student');
    return { rows: stus.map((s) => ({ ...s })), rowCount: stus.length };
  }

  if (sql.startsWith('SELECT v.*, def_inst.full_name AS default_instructor_name FROM vehicles v')) {
    const rows = memDb.vehicles.map((v) => {
      const defInst = memDb.users.find((u) => u.id === v.default_instructor_id);
      const paired = memDb.vehicles.find((p) => p.id === v.paired_vehicle_id);
      return {
        ...v,
        default_instructor_name: defInst?.full_name ?? null,
        paired_vehicle_code: paired?.code ?? null,
        paired_vehicle_label: paired?.label ?? null,
      };
    });
    return { rows, rowCount: rows.length };
  }

  if (sql.includes('FROM branches')) {
    return { rows: memDb.branches.map((b) => ({ ...b })), rowCount: memDb.branches.length };
  }

  if (sql.includes('FROM special_locations')) {
    return { rows: [], rowCount: 0 };
  }

  if (sql.includes('FROM instructor_work_rules')) {
    const wr = memDb.workRules.find((w) => w.instructor_id === String(params[0])) ?? memDb.workRules[0];
    return { rows: wr ? [{ ...wr }] : [], rowCount: wr ? 1 : 0 };
  }

  if (sql.includes('FROM blocked_periods')) {
    return { rows: memDb.blockedPeriods, rowCount: memDb.blockedPeriods.length };
  }

  if (sql.includes('FROM vehicle_blocked_periods')) {
    return { rows: memDb.vehicleBlockedPeriods, rowCount: memDb.vehicleBlockedPeriods.length };
  }

  if (sql.includes('FROM vehicle_availability_rules')) {
    return { rows: memDb.vehicleAvailabilityRules, rowCount: memDb.vehicleAvailabilityRules.length };
  }

  if (sql.includes('FROM schedule_time_blocks')) {
    return { rows: memDb.scheduleTimeBlocks, rowCount: memDb.scheduleTimeBlocks.length };
  }

  if (sql.includes('FROM student_availabilities')) {
    const list = memDb.availabilities.filter((a) => String(params[0]) === String(a.student_id));
    return { rows: list.length > 0 ? list : memDb.availabilities, rowCount: memDb.availabilities.length };
  }

  if (sql.includes('FROM student_saved_locations') || sql.includes('FROM student_intensive_periods')) {
    return { rows: [], rowCount: 0 };
  }

  if (sql.includes('FROM planned_rides') && sql.includes('JOIN users s ON s.id = r.student_id') && sql.includes('notification_jobs') === false && sql.includes('WHERE r.id = $1')) {
    const r = memDb.rides.find((x) => x.id === String(params[0]));
    if (!r) return { rows: [], rowCount: 0 };
    const s = memDb.users.find((u) => u.id === r.student_id);
    const i = memDb.users.find((u) => u.id === r.instructor_id);
    const v = memDb.vehicles.find((vh) => vh.id === r.vehicle_id);
    if (!s || !i) return { rows: [], rowCount: 0 };
    return {
      rows: [
        {
          lesson_id: r.id,
          instructor_id: r.instructor_id,
          student_id: r.student_id,
          lesson_date: r.lesson_date,
          start_time: r.start_time,
          end_time: r.end_time,
          duration_min: r.duration_min,
          category: r.category,
          lesson_topic: r.lesson_topic ?? null,
          lesson_status: r.status,
          is_published: r.is_published ?? true,
          pickup_label: r.pickup_label ?? '',
          pickup_address: r.pickup_address ?? '',
          pickup_lat: r.pickup_lat ?? null,
          pickup_lng: r.pickup_lng ?? null,
          dropoff_label: r.dropoff_label ?? '',
          dropoff_address: r.dropoff_address ?? '',
          student_email: s.email,
          student_name: s.full_name,
          student_is_active: s.is_active,
          student_account_status: s.account_status,
          reminder_emails_enabled: s.reminder_emails_enabled,
          reminder_24h_enabled: s.reminder_24h_enabled,
          reminder_2h_enabled: s.reminder_2h_enabled,
          reminder_push_enabled: s.reminder_push_enabled,
          instructor_name: i.full_name,
          reminders_master_enabled: i.reminders_master_enabled,
          reminder_offset_hours: i.reminder_offset_hours,
          vehicle_code: v?.code ?? null,
          vehicle_label: v?.label ?? null,
        },
      ],
      rowCount: 1,
    };
  }

  if (sql.includes('FROM planned_rides r') && sql.includes('driving_schools ds')) {
    const r = memDb.rides.find((x) => x.id === String(params[0]));
    if (!r) return { rows: [], rowCount: 0 };
    const s = memDb.users.find((u) => u.id === r.student_id);
    return {
      rows: [
        {
          reminder_24h_enabled: s?.reminder_24h_enabled ?? null,
          reminder_2h_enabled: s?.reminder_2h_enabled ?? null,
          reminder_push_enabled: s?.reminder_push_enabled ?? null,
          reminder_24h_default_enabled: memDb.school.reminder_24h_default_enabled,
          reminder_2h_default_enabled: memDb.school.reminder_2h_default_enabled,
          pickup_lat: r.pickup_lat ?? null,
          pickup_lng: r.pickup_lng ?? null,
        },
      ],
      rowCount: 1,
    };
  }

  if (sql.includes('FROM planned_rides') && sql.startsWith('SELECT')) {
    const rows = memDb.rides.map((r) => {
      const i = memDb.users.find((u) => u.id === r.instructor_id);
      const v = memDb.vehicles.find((x) => x.id === r.vehicle_id);
      const sv = memDb.vehicles.find((x) => x.id === r.secondary_vehicle_id);
      return {
        ...r,
        instructor_name: i?.full_name ?? 'Fahrlehrer',
        vehicle_code: v?.code ?? 'PKW',
        vehicle_label: v?.label ?? 'Fahrzeug',
        vehicle_type: v?.vehicle_type ?? 'car_manual',
        secondary_vehicle_code: sv?.code ?? null,
        secondary_vehicle_label: sv?.label ?? null,
        secondary_vehicle_type: sv?.vehicle_type ?? null,
      };
    });
    return { rows, rowCount: rows.length };
  }

  if (sql.startsWith('INSERT INTO planned_rides')) {
    const ride = {
      id: randomUUID(),
      school_id: String(params[0]),
      instructor_id: String(params[1]),
      created_by_user_id: String(params[2]),
      student_id: String(params[3]),
      branch_id: params[4],
      vehicle_id: params[5],
      secondary_vehicle_id: params[6],
      transmission: String(params[7]),
      category: String(params[8]),
      lesson_date: String(params[9]),
      start_time: String(params[10]),
      end_time: String(params[11]),
      duration_min: Number(params[12]),
      pickup_type: String(params[13]),
      pickup_label: String(params[14]),
      pickup_address: String(params[15]),
      pickup_lat: params[16],
      pickup_lng: params[17],
      dropoff_type: String(params[18]),
      dropoff_label: String(params[19]),
      dropoff_address: String(params[20]),
      dropoff_lat: params[21],
      dropoff_lng: params[22],
      estimated_deadhead_min: Number(params[23] ?? 0),
      estimated_deadhead_km: Number(params[24] ?? 0),
      status: String(params[25] ?? 'confirmed'),
      ai_note: params[26],
      source: String(params[27] ?? 'manual'),
      lesson_topic: params[28],
      internal_notes: params[29],
      filled_cancelled_ride_id: params[30] ?? null,
      is_published: true,
      buddy_handover_ride_id: null,
      counted_units: 0,
      counted_category: null,
      signature_status: 'unsigned',
    };
    memDb.rides.push(ride);
    return { rows: [{ id: ride.id }], rowCount: 1 };
  }

  if (sql.startsWith('INSERT INTO notification_jobs')) {
    const isStageParamInsert = sql.includes('VALUES ($1');
    const explicitJobType = isStageParamInsert
      ? String(params[0])
      : sql.match(/'(ride_reminder(?:_24h|_2h)?)'/)?.[1] ?? 'ride_reminder';
    const idempKey = isStageParamInsert ? String(params[1]) : String(params[0]);
    const instrId = isStageParamInsert ? String(params[2]) : String(params[1]);
    const stuId = isStageParamInsert ? String(params[3]) : String(params[2]);
    const lessonId = isStageParamInsert ? String(params[4]) : String(params[3]);
    const recip = isStageParamInsert ? String(params[5]) : String(params[4]);
    const payloadStr = isStageParamInsert ? String(params[6]) : String(params[5]);
    const schedFor = isStageParamInsert ? String(params[7]) : String(params[6]);

    const existingIdx = memDb.notificationJobs.findIndex(
      (j) =>
        j.idempotency_key === idempKey ||
        (j.lesson_id === lessonId && j.job_type === explicitJobType && j.status === 'pending'),
    );
    const job = {
      id: existingIdx >= 0 ? memDb.notificationJobs[existingIdx].id : randomUUID(),
      job_type: explicitJobType,
      idempotency_key: idempKey,
      instructor_id: instrId,
      student_id: stuId,
      lesson_id: lessonId,
      recipient_email: recip,
      payload: JSON.parse(payloadStr),
      scheduled_for: schedFor,
      status: 'pending',
      attempts: 0,
      max_attempts: 4,
      next_attempt_at: schedFor,
      last_error: null,
      created_at: new Date(),
    };
    if (existingIdx >= 0) memDb.notificationJobs[existingIdx] = job;
    else memDb.notificationJobs.push(job);
    return { rows: [{ id: job.id }], rowCount: 1 };
  }

  if (sql.startsWith('UPDATE notification_jobs SET status = \'cancelled\'')) {
    const lessonId = String(params[0]);
    for (const j of memDb.notificationJobs) {
      if (j.status !== 'pending') continue;
      if (j.lesson_id === lessonId || j.id === lessonId) {
        if (sql.includes('job_type = $2') && j.job_type !== params[1]) continue;
        if (sql.includes("job_type = 'ride_reminder'") && j.job_type !== 'ride_reminder') continue;
        j.status = 'cancelled';
        j.last_error = String(params[params.length - 1] ?? 'Cancelled');
      }
    }
    return { rows: [], rowCount: 1 };
  }

  if (sql.includes('FROM notification_jobs') && sql.includes("status = 'pending'") && sql.includes('FOR UPDATE SKIP LOCKED')) {
    const due = memDb.notificationJobs.filter((j) => j.status === 'pending');
    for (const d of due) {
      d.status = 'processing';
    }
    return { rows: due.map((d) => ({ ...d })), rowCount: due.length };
  }

  if (sql.startsWith('UPDATE notification_jobs SET status = \'sent\'')) {
    const job = memDb.notificationJobs.find((j) => j.id === String(params[0]));
    if (job) {
      job.status = 'sent';
      job.attempts = Number(job.attempts ?? 0) + 1;
    }
    return { rows: [], rowCount: job ? 1 : 0 };
  }

  if (sql.includes('FROM push_subscriptions') && sql.includes('user_id = $1') && sql.startsWith('SELECT')) {
    const subs = memDb.pushSubscriptions.filter(
      (p) => p.user_id === String(params[0]) && p.is_active !== false,
    );
    return { rows: subs.map((s) => ({ ...s })), rowCount: subs.length };
  }

  if (sql.startsWith('INSERT INTO push_subscriptions')) {
    const existing = memDb.pushSubscriptions.find(
      (s) => s.user_id === String(params[0]) && s.endpoint === String(params[2]),
    );
    if (existing) {
      existing.is_active = true;
      return { rows: [{ ...existing }], rowCount: 1 };
    }
    const sub = {
      id: randomUUID(),
      user_id: String(params[0]),
      school_id: String(params[1]),
      endpoint: String(params[2]),
      p256dh_key: String(params[3]),
      auth_key: String(params[4]),
      device_label: params[5] ?? 'Handy',
      is_active: true,
      last_used_at: null,
      created_at: new Date(),
    };
    memDb.pushSubscriptions.push(sub);
    return { rows: [{ ...sub }], rowCount: 1 };
  }

  if (sql.includes('reminder_push_enabled') && sql.includes('FROM users') && sql.startsWith('SELECT')) {
    const u = memDb.users.find((x) => x.id === String(params[0]));
    return { rows: u ? [{ ...u }] : [], rowCount: u ? 1 : 0 };
  }

  if (sql.startsWith('UPDATE users SET reminder_24h_enabled = COALESCE')) {
    const u = memDb.users.find((x) => x.id === String(params[2]));
    if (u) {
      if (params[0] !== null && params[0] !== undefined) {
        u.reminder_24h_enabled = Boolean(params[0]);
      }
      if (params[1] !== null && params[1] !== undefined) {
        u.reminder_2h_enabled = Boolean(params[1]);
      }
    }
    return { rows: [], rowCount: u ? 1 : 0 };
  }

  if (sql.startsWith('UPDATE users SET reminders_master_enabled = $1,')) {
    const inst = memDb.users.find((x) => x.id === String(params[5]));
    if (inst) {
      inst.reminders_master_enabled = Boolean(params[0]);
      if (params[1] !== null && params[1] !== undefined) {
        inst.reminder_offset_hours = Number(params[1]);
      }
      inst.notify_on_student_cancel = Boolean(params[2]);
      inst.min_cancel_notice_hours = Number(params[3]);
      if (params[4] !== null && params[4] !== undefined) {
        inst.notify_student_on_lesson_created = Boolean(params[4]);
      }
    }
    return { rows: [], rowCount: inst ? 1 : 0 };
  }

  return { rows: [], rowCount: 0 };
}

vi.mock('../db.js', () => ({
  getPool: () => ({
    query: vi.fn(async (sql: string, params?: unknown[]) => runQuery(sql, params ?? [])),
    connect: vi.fn(async () => ({
      query: vi.fn(async (sql: string, params?: unknown[]) => runQuery(sql, params ?? [])),
      release: vi.fn(),
    })),
  }),
  withTransaction: vi.fn(async (fn: (client: { query: (sql: string, params?: unknown[]) => Promise<unknown> }) => Promise<unknown>) =>
    fn({
      query: vi.fn(async (sql: string, params?: unknown[]) => runQuery(sql, params ?? [])),
    }),
  ),
}));

vi.mock('web-push', async (importOriginal) => {
  const actual = await importOriginal<typeof import('web-push')>();
  return {
    ...actual,
    sendNotification: sentPushSpy,
    setVapidDetails: vi.fn(),
    default: {
      setVapidDetails: vi.fn(),
      sendNotification: sentPushSpy,
    },
  };
});

vi.mock('../services/mailer.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../services/mailer.js')>();
  return {
    ...actual,
    getEffectiveSmtpConfig: vi.fn(async () => ({
      configured: true,
      host: 'smtp.example.test',
      port: 587,
      secure: false,
      user: 'noreply@example.test',
      pass: 'secret',
      fromEmail: 'noreply@example.test',
      fromName: 'RoutePilot Test',
    })),
    sendRideReminderEmail: async (params: Record<string, unknown>) => {
      sentReminderMailSpy(params);
    },
  };
});

import { createApp } from '../app.js';
import { signJwt } from '../services/crypto.js';
import { createAnonymizationSession } from '../services/anonymizer.js';
import { calculateDarknessWindow, evaluateNightRideDarknessWarning } from '../services/darkness.js';
import { resolveEndOfDayAnchorLocation } from '../services/distance.js';
import { loadSchoolFahrlgConfig } from '../services/fahrlgCompliance.js';
import { generateLocalHeuristicPlan } from '../services/localOptimizer.js';
import { syncRideReminderJob, cancelRideReminderJobs, processDueNotificationJobs } from '../services/notifications.js';
import { buildSchedulingPrompts } from '../services/promptBuilder.js';
import { findBestSlotsForStudent } from '../services/slotFinder.js';
import { computeVehicleLiveLocations } from '../services/vehicleLocations.js';
import { resolveRequiredVehicle } from '../services/vehicles.js';
import type {
  BranchDto,
  InstructorProfileDto,
  PlannedRideDto,
  StudentDto,
  VehicleDto,
  WorkRulesDto,
} from '../types.js';

describe('v2.18.0 Operational Practices Suite (#1, #6, #11, #12, #15, #21)', () => {
  beforeEach(() => {
    resetMemDb();
  });

  afterEach(() => {
    vi.clearAllMocks();
  });

  it('#1 resolves End-of-Day anchor, pseudonymizes strictly as EOD1, and pulls last ride closer to EOD', () => {
    const branches: BranchDto[] = [
      {
        id: BRANCH_1_ID,
        instructorId: INSTR_A_ID,
        name: 'Filiale Süd',
        street: 'Passauer Str. 20',
        postalCode: '94315',
        city: 'Straubing',
        lat: 48.875,
        lng: 12.58,
        color: '#0f766e',
        isDefaultStart: true,
        isDefaultEnd: true,
        isActive: true,
      },
    ];
    const profile: InstructorProfileDto = {
      id: INSTR_A_ID,
      fullName: 'Max Fahrlehrer',
      homeStreet: 'Geheimstr. 99',
      homePostalCode: '94315',
      homeCity: 'Straubing',
      homeLat: 48.91,
      homeLng: 12.52,
      endOfDayAnchorEnabled: true,
      endOfDayAnchorType: 'instructor_home',
      endOfDayWeight: 'high',
    };
    const eod = resolveEndOfDayAnchorLocation({ instructorProfile: profile, branches });
    expect(eod.enabled).toBe(true);
    expect(eod.anchorType).toBe('instructor_home');
    expect(eod.location?.lat).toBe(48.91);

    const veh: VehicleDto = {
      id: VEH_CAR_ID,
      instructorId: INSTR_A_ID,
      code: 'SR-SCHALTER 1',
      label: 'VW Golf 8',
      vehicleType: 'car_manual',
      transmission: 'manual',
      compatibleClasses: ['B'],
      homeLocation: 'Filiale Süd',
      homeBranchId: BRANCH_1_ID,
      usedPrivately: false,
      isDefaultForTransmission: true,
      isActive: true,
      color: '#0f766e',
    };

    const farStudent: StudentDto = {
      id: STU_1_ID,
      instructorId: INSTR_A_ID,
      email: 'a@test.de',
      hasLogin: false,
      fullName: 'Fern Schüler',
      shortCode: 'FS',
      phone: null,
      homeStreet: 'Ostweg 1',
      homePostalCode: '94315',
      homeCity: 'Bogen',
      homeLat: 48.91,
      homeLng: 12.69, // far east from EOD (12.52)
      defaultBranchId: BRANCH_1_ID,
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
      desiredLessonsPerWeek: 1,
      lessonDurationMin: 90,
      studentStatus: 'active',
      notes: null,
      isActive: true,
      availabilities: [
        {
          dayOfWeek: 2,
          specificDate: '2026-12-15',
          startTime: '14:30',
          endTime: '18:00',
          pickupOverrideAddress: null,
          isExclusion: false,
          note: null,
        },
      ],
      nextLessonVehicle: {
        transmission: 'manual',
        vehicleId: VEH_CAR_ID,
        vehicleCode: 'SR-SCHALTER 1',
        vehicleLabel: 'VW Golf 8',
        reason: 'B',
        source: 'class_rule',
      },
      requiredSpecialUnits: { overland: 5, highway: 4, night: 3, specialClass: 0 },
    };

    const nearEodStudent: StudentDto = {
      ...farStudent,
      id: STU_2_ID,
      fullName: 'Nah EOD Schüler',
      shortCode: 'NS',
      homeLat: 48.909,
      homeLng: 12.522, // right next to EOD instructor home (48.91, 12.52)
    };

    const workRules: WorkRulesDto = {
      instructorId: INSTR_A_ID,
      activeDays: [1, 2, 3, 4, 5],
      daySchedules: {
        mon: { enabled: true, start: '08:00', end: '18:00' },
        tue: { enabled: true, start: '08:00', end: '18:00' },
        wed: { enabled: true, start: '08:00', end: '18:00' },
        thu: { enabled: true, start: '08:00', end: '18:00' },
        fri: { enabled: true, start: '08:00', end: '18:00' },
        sat: { enabled: false, start: '09:00', end: '13:00' },
        sun: { enabled: false, start: '09:00', end: '13:00' },
      },
      startTime: '08:00',
      endTime: '18:00',
      bufferMinutes: 15,
      vehicleSwitchBufferMinutes: 30,
      defaultLessonDurationMin: 90,
      holidays: [],
      routingSettings: { enableExternalRouting: false, osrmBaseUrl: '', geocodingMode: 'address' },
      b197ManualFromLesson: 5,
      b197ManualLessonCount: 10,
    };

    const session = createAnonymizationSession({
      instructorProfile: profile,
      branches,
      vehicles: [veh],
      students: [farStudent, nearEodStudent],
      workRules,
      blockedPeriods: [],
      lockedLessons: [],
      rangeStart: '2026-12-15',
      rangeEnd: '2026-12-15',
    });

    const userPayload = buildSchedulingPrompts({
      instructorProfile: {
        ...profile,
        endOfDayAnchorType: 'custom',
        endOfDayAnchorAddress: 'Sonder-Feierabendstr. 77, 94315 Straubing',
        endOfDayAnchorLat: 48.91,
        endOfDayAnchorLng: 12.52,
      },
      branches,
      vehicles: [veh],
      students: [farStudent, nearEodStudent],
      workRules,
      blockedPeriods: [],
      lockedLessons: [],
      rangeStart: '2026-12-15',
      rangeEnd: '2026-12-15',
    }).userPrompt;
    expect(userPayload).toContain('EOD1');
    expect(userPayload).toContain('end_of_day_anchor');
    expect(userPayload).not.toContain('Geheimstr. 99');
    expect(userPayload).not.toContain('Sonder-Feierabendstr. 77');

    const plan = generateLocalHeuristicPlan({
      instructorId: INSTR_A_ID,
      instructorProfile: profile,
      rangeStart: '2026-12-15',
      rangeEnd: '2026-12-15',
      branches,
      vehicles: [veh],
      students: [farStudent, nearEodStudent],
      workRules,
      blockedPeriods: [],
      lockedLessons: [],
      session,
    });
    const sorted = plan.lessons.slice().sort((a, b) => a.startTime.localeCompare(b.startTime));
    expect(sorted).toHaveLength(2);
    expect(sorted[sorted.length - 1]?.studentId).toBe(STU_2_ID);
  });

  it('#6 enforces civil twilight / sunset night window in AI planner and warns non-blockingly on early manual night rides', () => {
    const dusk = calculateDarknessWindow('2026-12-15', 48.875, 12.58, {
      mode: 'after_civil_dusk',
      offsetMinutes: 0,
    });
    const sunsetOffset = calculateDarknessWindow('2026-12-15', 48.875, 12.58, {
      mode: 'after_sunset',
      offsetMinutes: 15,
    });
    expect(dusk.eveningDarkFrom).toBe(dusk.civilDusk);
    expect(sunsetOffset.eveningDarkFrom > sunsetOffset.sunset).toBe(true);

    const warn = evaluateNightRideDarknessWarning({
      date: '2026-12-15',
      startTime: '15:00',
      endTime: '15:45',
      category: 'night',
      branches: memDb.branches.map((b) => ({
        id: String(b.id),
        instructorId: String(b.instructor_id),
        name: String(b.name),
        street: String(b.street),
        postalCode: String(b.postal_code),
        city: String(b.city),
        lat: Number(b.lat),
        lng: Number(b.lng),
        color: '#0f766e',
        isDefaultStart: true,
        isDefaultEnd: true,
        isActive: true,
      })),
      school: { nightRideRuleMode: 'after_civil_dusk', nightRideOffsetMinutes: 0 },
    });
    expect(warn.isTooEarly).toBe(true);
    expect(warn.warningMessage).toContain('Dunkelheits-Hinweis');

    const workRules: WorkRulesDto = {
      instructorId: INSTR_A_ID,
      activeDays: [1, 2, 3, 4, 5],
      daySchedules: {
        mon: { enabled: true, start: '08:00', end: '21:00' },
        tue: { enabled: true, start: '08:00', end: '21:00' },
        wed: { enabled: true, start: '08:00', end: '21:00' },
        thu: { enabled: true, start: '08:00', end: '21:00' },
        fri: { enabled: true, start: '08:00', end: '21:00' },
        sat: { enabled: false, start: '09:00', end: '13:00' },
        sun: { enabled: false, start: '09:00', end: '13:00' },
      },
      startTime: '08:00',
      endTime: '21:00',
      bufferMinutes: 15,
      vehicleSwitchBufferMinutes: 30,
      defaultLessonDurationMin: 45,
      holidays: [],
      routingSettings: { enableExternalRouting: false, osrmBaseUrl: '', geocodingMode: 'address' },
      b197ManualFromLesson: 5,
      b197ManualLessonCount: 10,
    };
    const branches: BranchDto[] = [
      {
        id: BRANCH_1_ID,
        instructorId: INSTR_A_ID,
        name: 'Filiale Süd',
        street: 'Passauer Str. 20',
        postalCode: '94315',
        city: 'Straubing',
        lat: 48.875,
        lng: 12.58,
        color: '#0f766e',
        isDefaultStart: true,
        isDefaultEnd: true,
        isActive: true,
      },
    ];
    const veh: VehicleDto = {
      id: VEH_CAR_ID,
      instructorId: INSTR_A_ID,
      code: 'SR-SCHALTER 1',
      label: 'VW Golf 8',
      vehicleType: 'car_manual',
      transmission: 'manual',
      compatibleClasses: ['B'],
      homeLocation: 'Filiale Süd',
      homeBranchId: BRANCH_1_ID,
      usedPrivately: false,
      isDefaultForTransmission: true,
      isActive: true,
      color: '#0f766e',
    };
    const nightStu: StudentDto = {
      id: STU_1_ID,
      instructorId: INSTR_A_ID,
      email: 'n@test.de',
      hasLogin: false,
      fullName: 'Nacht Schüler',
      shortCode: 'NS',
      phone: null,
      homeStreet: 'Bahnhofstr. 10',
      homePostalCode: '94315',
      homeCity: 'Straubing',
      homeLat: 48.878,
      homeLng: 12.576,
      defaultBranchId: BRANCH_1_ID,
      licenseClass: 'B',
      completedLessonsCount: 8,
      completedRegularUnits: 8,
      completedOverlandUnits: 5,
      completedHighwayUnits: 4,
      completedNightUnits: 0,
      completedSpecialUnits: 0,
      b197SwitchAtLesson: null,
      vehicleOverrideId: null,
      secondaryVehicleOverrideId: null,
      transmissionOverride: null,
      desiredLessonsPerWeek: 1,
      lessonDurationMin: 45,
      studentStatus: 'active',
      notes: null,
      isActive: true,
      availabilities: [
        {
          dayOfWeek: 2,
          specificDate: '2026-12-15',
          startTime: '14:00',
          endTime: '20:30',
          pickupOverrideAddress: null,
          isExclusion: false,
          note: null,
        },
      ],
      nextLessonVehicle: {
        transmission: 'manual',
        vehicleId: VEH_CAR_ID,
        vehicleCode: 'SR-SCHALTER 1',
        vehicleLabel: 'VW Golf 8',
        reason: 'B',
        source: 'class_rule',
      },
      requiredSpecialUnits: { overland: 5, highway: 4, night: 3, specialClass: 0 },
    };

    const profile: InstructorProfileDto = {
      id: INSTR_A_ID,
      fullName: 'Max Fahrlehrer',
      homeStreet: 'Heimweg 5',
      homePostalCode: '94315',
      homeCity: 'Straubing',
      homeLat: 48.889,
      homeLng: 12.56,
    };

    const session = createAnonymizationSession({
      instructorProfile: profile,
      branches,
      vehicles: [veh],
      students: [nightStu],
      workRules,
      blockedPeriods: [],
      lockedLessons: [],
      rangeStart: '2026-12-15',
      rangeEnd: '2026-12-15',
    });

    const nightPlan = generateLocalHeuristicPlan({
      instructorId: INSTR_A_ID,
      instructorProfile: profile,
      rangeStart: '2026-12-15',
      rangeEnd: '2026-12-15',
      branches,
      vehicles: [veh],
      students: [nightStu],
      workRules,
      blockedPeriods: [],
      lockedLessons: [],
      session,
      planningOptions: { enabledCategories: ['night'], preferSpecialBlocks: true, maxBlockUnits: 3 },
      darknessOptions: { mode: 'after_civil_dusk', offsetMinutes: 0 },
    });
    expect(nightPlan.lessons.length).toBeGreaterThan(0);
    for (const l of nightPlan.lessons) {
      expect(l.category).toBe('night');
      expect(l.startTime >= dusk.eveningDarkFrom).toBe(true);
    }
  });

  it('#11 auto-attaches paired vehicle and returns HTTP 409 PAIRED_VEHICLE_UNAVAILABLE when partner is busy', async () => {
    const app = await createApp();
    const token = signJwt({ sub: INSTR_A_ID, role: 'instructor', email: 'max@fahrschule.de' });

    const createOk = await app.inject({
      method: 'POST',
      url: '/api/instructor/lessons',
      headers: { authorization: `Bearer ${token}` },
      payload: {
        studentId: STU_A_ID,
        vehicleId: VEH_MOTO_ID,
        category: 'regular',
        date: '2026-12-15',
        startTime: '10:00',
        endTime: '11:30',
        pickupType: 'home',
        pickupLabel: 'Wohnort Lisa',
        pickupAddress: 'Ringstr. 12, 94315 Straubing',
        dropoffType: 'home',
        dropoffLabel: 'Wohnort Lisa',
        dropoffAddress: 'Ringstr. 12, 94315 Straubing',
        status: 'confirmed',
        sendCreationEmail: false,
      },
    });
    expect(createOk.statusCode).toBe(201);
    const createdRide = createOk.json().lessons[0] as PlannedRideDto;
    expect(createdRide.vehicleId).toBe(VEH_MOTO_ID);
    expect(createdRide.secondaryVehicleId).toBe(VEH_CAR_ID);

    // Clear that ride and instead busy VEH_CAR_ID via another instructor at 13:00-14:30
    memDb.rides = [
      {
        id: randomUUID(),
        school_id: SCHOOL_ID,
        instructor_id: INSTR_B_ID,
        student_id: STU_1_ID,
        branch_id: BRANCH_1_ID,
        vehicle_id: VEH_CAR_ID,
        secondary_vehicle_id: null,
        transmission: 'manual',
        category: 'regular',
        lesson_date: '2026-12-16',
        start_time: '13:00',
        end_time: '14:30',
        duration_min: 90,
        pickup_type: 'home',
        pickup_label: 'Tim',
        pickup_address: 'Bahnhofstr. 10, 94315 Straubing',
        dropoff_type: 'home',
        dropoff_label: 'Tim',
        dropoff_address: 'Bahnhofstr. 10, 94315 Straubing',
        status: 'confirmed',
        is_published: true,
        source: 'manual',
        signature_status: 'unsigned',
      },
    ];

    const blockedPair = await app.inject({
      method: 'POST',
      url: '/api/instructor/lessons',
      headers: { authorization: `Bearer ${token}` },
      payload: {
        studentId: STU_A_ID,
        vehicleId: VEH_MOTO_ID,
        category: 'regular',
        date: '2026-12-16',
        startTime: '13:15',
        endTime: '14:00',
        pickupType: 'home',
        pickupLabel: 'Wohnort Lisa',
        pickupAddress: 'Ringstr. 12, 94315 Straubing',
        dropoffType: 'home',
        dropoffLabel: 'Wohnort Lisa',
        dropoffAddress: 'Ringstr. 12, 94315 Straubing',
        status: 'confirmed',
        sendCreationEmail: false,
      },
    });
    expect(blockedPair.statusCode).toBe(409);
    expect(blockedPair.json().code).toBe('PAIRED_VEHICLE_UNAVAILABLE');

    // Direct resolveRequiredVehicle unit assertion with busy partner
    const vehObjs = memDb.vehicles as unknown as VehicleDto[];
    const resUnit = resolveRequiredVehicle({
      student: {
        id: STU_A_ID,
        licenseClass: 'A',
        completedLessonsCount: 0,
        nextLessonVehicle: {
          transmission: 'manual',
          vehicleId: VEH_MOTO_ID,
          vehicleCode: 'SR-MOTO 1',
          vehicleLabel: 'BMW F800R',
          reason: 'A',
          source: 'class_rule',
        },
      } as unknown as StudentDto,
      vehicles: [
        {
          id: VEH_CAR_ID,
          instructorId: INSTR_A_ID,
          code: 'SR-SCHALTER 1',
          label: 'VW Golf 8',
          vehicleType: 'car_manual',
          transmission: 'manual',
          compatibleClasses: ['B'],
          homeLocation: 'Filiale',
          homeBranchId: BRANCH_1_ID,
          usedPrivately: false,
          isDefaultForTransmission: true,
          isActive: true,
          color: '#0f766e',
        },
        {
          id: VEH_MOTO_ID,
          instructorId: INSTR_A_ID,
          code: 'SR-MOTO 1',
          label: 'BMW F800R',
          vehicleType: 'motorcycle',
          transmission: 'manual',
          compatibleClasses: ['A'],
          homeLocation: 'Filiale',
          homeBranchId: BRANCH_1_ID,
          usedPrivately: false,
          isDefaultForTransmission: false,
          isActive: true,
          color: '#d97706',
          requiresPairedVehicle: true,
          pairedVehicleCategory: 'car_manual',
          pairedVehicleId: VEH_CAR_ID,
        },
      ],
      lessonOverrideVehicleId: VEH_MOTO_ID,
      busyVehicleIds: new Set([VEH_CAR_ID]),
    });
    expect(resUnit.secondaryVehicleId).toBeNull();
    expect(resUnit.warning).toBeTruthy();
    expect(vehObjs.length).toBeGreaterThan(0);
  });

  it('#12 serves GET /api/vehicles/locations with in_ride, parked, Maps navigationUrl & endOfDayLocation (RBAC enforced)', async () => {
    memDb.rides = [
      {
        id: randomUUID(),
        school_id: SCHOOL_ID,
        instructor_id: INSTR_A_ID,
        student_id: STU_1_ID,
        branch_id: BRANCH_1_ID,
        vehicle_id: VEH_CAR_ID,
        secondary_vehicle_id: null,
        transmission: 'manual',
        category: 'regular',
        lesson_date: '2026-12-15',
        start_time: '09:30',
        end_time: '11:00',
        duration_min: 90,
        pickup_type: 'home',
        pickup_label: 'Wohnort Tim',
        pickup_address: 'Bahnhofstr. 10, 94315 Straubing',
        pickup_lat: 48.878,
        pickup_lng: 12.576,
        dropoff_type: 'meeting_point',
        dropoff_label: 'Stadtplatz Bogen',
        dropoff_address: 'Stadtplatz 1, 94327 Bogen',
        dropoff_lat: 48.911,
        dropoff_lng: 12.689,
        status: 'confirmed',
        is_published: true,
        source: 'manual',
      },
    ];
    const app = await createApp();
    const dispToken = signJwt({ sub: DISP_ID, role: 'dispatcher', email: 'buero@fahrschule.de' });
    const stuToken = signJwt({ sub: STU_1_ID, role: 'student', email: 'tim@schueler.de' });

    const forbiddenRes = await app.inject({
      method: 'GET',
      url: '/api/vehicles/locations?date=2026-12-15&at=10:15',
      headers: { authorization: `Bearer ${stuToken}` },
    });
    expect(forbiddenRes.statusCode).toBe(403);

    const okRes = await app.inject({
      method: 'GET',
      url: '/api/vehicles/locations?date=2026-12-15&at=10:15',
      headers: { authorization: `Bearer ${dispToken}` },
    });
    expect(okRes.statusCode).toBe(200);
    const body = okRes.json();
    const car = body.vehicles.find((v: { vehicleId: string }) => v.vehicleId === VEH_CAR_ID);
    const auto = body.vehicles.find((v: { vehicleId: string }) => v.vehicleId === VEH_AUTO_ID);
    expect(car.status).toBe('in_ride');
    expect(car.freeAt).toBe('11:00');
    expect(car.currentInstructorName).toBe('Max Fahrlehrer');
    expect(car.locationLabel).toBe('Stadtplatz Bogen');
    expect(car.navigationUrl).toContain('google.com/maps/search');
    expect(car.endOfDayLocation.label).toBe('Filiale Straubing Süd');
    expect(car.endOfDayLocation.locationType).toBe('branch');
    expect(car.endOfDayLocation.expectedAt).toBe('11:00');
    expect(auto.status).toBe('parked');

    // After shift end (11:30): non-private car stands at branch, not last student's dropoff
    const afterShiftRes = await app.inject({
      method: 'GET',
      url: '/api/vehicles/locations?date=2026-12-15&at=11:30',
      headers: { authorization: `Bearer ${dispToken}` },
    });
    expect(afterShiftRes.statusCode).toBe(200);
    const carAfterShift = afterShiftRes
      .json()
      .vehicles.find((v: { vehicleId: string }) => v.vehicleId === VEH_CAR_ID);
    expect(carAfterShift.status).toBe('parked');
    expect(carAfterShift.parkingReason).toBe('shift_end');
    expect(carAfterShift.locationLabel).toBe('Filiale Straubing Süd');

    // Switch car to privately kept -> loadSchoolInstructorProfiles resolves instructor's home address
    const carRow = memDb.vehicles.find((v) => v.id === VEH_CAR_ID);
    if (carRow) carRow.used_privately = true;
    const privAfterRes = await app.inject({
      method: 'GET',
      url: '/api/vehicles/locations?date=2026-12-15&at=11:30',
      headers: { authorization: `Bearer ${dispToken}` },
    });
    expect(privAfterRes.statusCode).toBe(200);
    const privCar = privAfterRes
      .json()
      .vehicles.find((v: { vehicleId: string }) => v.vehicleId === VEH_CAR_ID);
    expect(privCar.parkingReason).toBe('shift_end');
    expect(privCar.locationLabel).toBe('Wohnort Max Fahrlehrer');
    expect(privCar.locationAddress).toBe('Heimweg 5, 94315 Straubing');
    expect(privCar.endOfDayLocation.label).toBe('Wohnort Max Fahrlehrer');
    expect(privCar.endOfDayLocation.locationType).toBe('instructor_home');
  });

  it('#15 queues & delivers 24h and 2h email + student Web Push reminders and isolates /api/student/push/* vs /api/push/*', async () => {
    const app = await createApp();
    const stuToken = signJwt({ sub: STU_1_ID, role: 'student', email: 'tim@schueler.de' });
    const instToken = signJwt({ sub: INSTR_A_ID, role: 'instructor', email: 'max@fahrschule.de' });

    // Staff cannot call student push subscribe; student cannot call staff /api/push/subscriptions
    const staffDenied = await app.inject({
      method: 'GET',
      url: '/api/student/push/subscriptions',
      headers: { authorization: `Bearer ${instToken}` },
    });
    expect(staffDenied.statusCode).toBe(403);

    const stuStaffDenied = await app.inject({
      method: 'GET',
      url: '/api/push/subscriptions',
      headers: { authorization: `Bearer ${stuToken}` },
    });
    expect(stuStaffDenied.statusCode).toBe(403);

    const subRes = await app.inject({
      method: 'POST',
      url: '/api/student/push/subscribe',
      headers: { authorization: `Bearer ${stuToken}` },
      payload: {
        endpoint: 'https://push.example.test/student/device-1',
        keys: { p256dh: 'BTestStudentPushP256dhKeyValue1234567890', auth: 'AuthKey12345' },
        deviceLabel: 'Pixel Smartphone',
      },
    });
    expect(subRes.statusCode).toBe(201);
    expect(memDb.pushSubscriptions).toHaveLength(1);

    const rideId = randomUUID();
    memDb.rides.push({
      id: rideId,
      school_id: SCHOOL_ID,
      instructor_id: INSTR_A_ID,
      student_id: STU_1_ID,
      branch_id: BRANCH_1_ID,
      vehicle_id: VEH_CAR_ID,
      secondary_vehicle_id: null,
      transmission: 'manual',
      category: 'regular',
      lesson_date: '2026-12-20',
      start_time: '10:00',
      end_time: '11:30',
      duration_min: 90,
      pickup_type: 'home',
      pickup_label: 'Wohnort Tim',
      pickup_address: 'Bahnhofstr. 10, 94315 Straubing',
      pickup_lat: 48.878,
      pickup_lng: 12.576,
      dropoff_type: 'home',
      dropoff_label: 'Wohnort Tim',
      dropoff_address: 'Bahnhofstr. 10, 94315 Straubing',
      status: 'confirmed',
      is_published: true,
      source: 'manual',
    });

    const syncRes = await syncRideReminderJob(rideId, {
      now: new Date('2026-12-18T12:00:00Z'),
    });
    expect(syncRes.action).toBe('scheduled');
    const types = memDb.notificationJobs.map((j) => j.job_type).sort();
    expect(types).toEqual(['ride_reminder_24h', 'ride_reminder_2h']);

    // Simulate jobs due at T-24h / T-2h while lesson start is still >20m away
    const summary = await processDueNotificationJobs({
      now: new Date('2026-12-20T07:30:00Z'),
    });
    expect(summary.sent).toBe(2);
    expect(sentReminderMailSpy).toHaveBeenCalledTimes(2);
    expect(String(sentReminderMailSpy.mock.calls[0]?.[0]?.pickupNavUrl)).toContain(
      'google.com/maps/search',
    );
    expect(sentPushSpy).toHaveBeenCalled();

    // Reschedule / cancel check
    const ride2Id = randomUUID();
    memDb.rides.push({
      ...memDb.rides[0],
      id: ride2Id,
      lesson_date: '2026-12-21',
    });
    await syncRideReminderJob(ride2Id, { now: new Date('2026-12-18T12:00:00Z') });
    await cancelRideReminderJobs(ride2Id, 'Abgesagt');
    const pendingForRide2 = memDb.notificationJobs.filter(
      (j) => j.lesson_id === ride2Id && j.status === 'pending',
    );
    expect(pendingForRide2).toHaveLength(0);
  });

  it('#21 ranks low-detour free slots in POST /api/slots/find-best, enforces exclusions & instructor lock', async () => {
    // Seed an existing ride on 2026-12-15 08:00-09:00 so 09:15 has minimal transition vs 11:00
    memDb.rides = [
      {
        id: randomUUID(),
        school_id: SCHOOL_ID,
        instructor_id: INSTR_A_ID,
        student_id: STU_2_ID,
        branch_id: BRANCH_1_ID,
        vehicle_id: VEH_CAR_ID,
        secondary_vehicle_id: null,
        transmission: 'manual',
        category: 'regular',
        lesson_date: '2026-12-15',
        start_time: '07:45',
        end_time: '08:45',
        duration_min: 60,
        pickup_type: 'home',
        pickup_label: 'Wohnort Nah',
        pickup_address: 'Bahnhofstr. 12, 94315 Straubing',
        pickup_lat: 48.8781,
        pickup_lng: 12.5761,
        dropoff_type: 'home',
        dropoff_label: 'Wohnort Nah',
        dropoff_address: 'Bahnhofstr. 12, 94315 Straubing',
        dropoff_lat: 48.8781,
        dropoff_lng: 12.5761,
        status: 'confirmed',
        is_published: true,
        source: 'manual',
      },
    ];

    const app = await createApp();
    const dispToken = signJwt({ sub: DISP_ID, role: 'dispatcher', email: 'buero@fahrschule.de' });
    const instToken = signJwt({ sub: INSTR_A_ID, role: 'instructor', email: 'max@fahrschule.de' });

    const dispRes = await app.inject({
      method: 'POST',
      url: '/api/slots/find-best',
      headers: { authorization: `Bearer ${dispToken}` },
      payload: {
        studentId: STU_1_ID,
        dateFrom: '2026-12-15',
        dateTo: '2026-12-15',
        durationMin: 90,
        category: 'regular',
        maxResults: 6,
      },
    });
    expect(dispRes.statusCode).toBe(200);
    const body = dispRes.json();
    expect(body.candidates.length).toBeGreaterThan(0);
    expect(body.candidates[0].date).toBe('2026-12-15');
    expect(body.candidates[0].instructorId).toBe(INSTR_A_ID);

    // Night ride at 09:00-12:00 excluded by darkness filter
    const nightBlocked = await app.inject({
      method: 'POST',
      url: '/api/slots/find-best',
      headers: { authorization: `Bearer ${instToken}` },
      payload: {
        studentId: STU_1_ID,
        dateFrom: '2026-12-15',
        dateTo: '2026-12-15',
        durationMin: 45,
        category: 'night',
        instructorId: INSTR_B_ID, // instructor role locks search to self (INSTR_A_ID)
      },
    });
    expect(nightBlocked.statusCode).toBe(200);
    expect(nightBlocked.json().candidates).toHaveLength(0);
    expect(nightBlocked.json().excludedSummary.instructorsChecked).toBe(1);
    expect(nightBlocked.json().excludedSummary.darknessConflicts).toBeGreaterThan(0);

    // Unused helper check to ensure clean import & config sanity
    const cfg = await loadSchoolFahrlgConfig(SCHOOL_ID);
    expect(cfg.maxDailyPracticalMinutes).toBe(495);
    expect(typeof computeVehicleLiveLocations).toBe('function');
    expect(typeof findBestSlotsForStudent).toBe('function');
    await app.close();
  });

  it('supports unified notification settings without legacy reminderOffsetHours and student 24h/2h stages', async () => {
    const app = await createApp();
    const instToken = signJwt({ sub: INSTR_A_ID, role: 'school_admin', email: 'max@fahrschule.de' });

    const unifiedRes = await app.inject({
      method: 'PUT',
      url: '/api/instructor/notification-settings',
      headers: { authorization: `Bearer ${instToken}` },
      payload: {
        remindersMasterEnabled: true,
        notifyOnStudentCancel: false,
        minCancelNoticeHours: 12,
        notifyStudentOnLessonCreated: true,
      },
    });
    expect(unifiedRes.statusCode).toBe(200);
    expect(unifiedRes.json().instructorProfile.reminderOffsetHours).toBe(12);
    expect(unifiedRes.json().instructorProfile.notifyOnStudentCancel).toBe(false);

    const stuStageRes = await app.inject({
      method: 'PUT',
      url: `/api/instructor/students/${STU_A_ID}`,
      headers: { authorization: `Bearer ${instToken}` },
      payload: {
        fullName: 'Lisa Motorrad',
        phone: null,
        email: 'lisa.moto@schueler.de',
        homeStreet: 'Ringstr. 12',
        homePostalCode: '94315',
        homeCity: 'Straubing',
        homeLat: 48.881,
        homeLng: 12.572,
        defaultBranchId: BRANCH_1_ID,
        licenseClass: 'A',
        completedLessonsCount: 0,
        desiredLessonsPerWeek: 1,
        lessonDurationMin: 90,
        studentStatus: 'active',
        isActive: true,
        reminderEmailsEnabled: true,
        reminder24hEnabled: false,
        reminder2hEnabled: true,
      },
    });
    expect(stuStageRes.statusCode).toBe(200);
    const updatedLisa = stuStageRes
      .json()
      .students.find((s: { id: string }) => s.id === STU_A_ID);
    expect(updatedLisa.reminder24hEnabled).toBe(false);
    expect(updatedLisa.reminder2hEnabled).toBe(true);
    await app.close();
  });
});
