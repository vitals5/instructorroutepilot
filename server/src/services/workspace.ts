import type pg from 'pg';
import { getPool } from '../db.js';
import type {
  AccountStatus,
  AvailabilitySlotDto,
  BlockedPeriodDto,
  BranchDto,
  DaySchedule,
  GermanState,
  InstructorProfileDto,
  InstructorWorkspaceDto,
  InviteDeliveryStatus,
  LicenseClass,
  PlannedRideDto,
  RideCategory,
  RideTransmissionType,
  RoutingSettings,
  StudentDto,
  StudentStatus,
  TransmissionType,
  VehicleDto,
  VehicleType,
  WeekdayKey,
  WorkRulesDto,
} from '../types.js';
import {
  sanitizeLegacyCustomLabel,
  sanitizeLegacyCustomNote,
} from './anonymizer.js';
import { decryptSecret } from './crypto.js';
import { normalizePgTime } from './dateUtils.js';
import { getRequiredSpecialUnits } from './trainingRules.js';
import { resolveRequiredVehicle } from './vehicles.js';

const DEFAULT_DAY_SCHEDULES: Record<WeekdayKey, DaySchedule> = {
  mon: { enabled: true, start: '08:00', end: '20:00' },
  tue: { enabled: true, start: '08:00', end: '20:00' },
  wed: { enabled: true, start: '08:00', end: '20:00' },
  thu: { enabled: true, start: '08:00', end: '20:00' },
  fri: { enabled: true, start: '08:00', end: '18:00' },
  sat: { enabled: false, start: '09:00', end: '14:00' },
  sun: { enabled: false, start: '09:00', end: '14:00' },
};

const DEFAULT_ROUTING: RoutingSettings = {
  enableExternalRouting: true,
  osrmBaseUrl: 'https://router.project-osrm.org',
  geocodingMode: 'address',
};

export async function loadInstructorWorkRules(
  instructorId: string,
  db: pg.Pool | pg.PoolClient = getPool(),
): Promise<WorkRulesDto> {
  const res = await db.query<{
    instructor_id: string;
    active_days: number[];
    day_schedules: Record<WeekdayKey, DaySchedule> | null;
    start_time: string;
    end_time: string;
    buffer_minutes: number;
    vehicle_switch_buffer_minutes: number;
    default_lesson_duration_min: number;
    federal_state: GermanState;
    b197_manual_from_lesson: number;
    b197_manual_lesson_count: number | null;
    routing_settings: RoutingSettings | null;
    inactive_student_retention_months?: number | null;
    auto_delete_inactive_students?: boolean | null;
  }>('SELECT * FROM work_rules WHERE instructor_id = $1', [instructorId]);

  const row = res.rows[0];
  if (!row) {
    return {
      instructorId,
      activeDays: [1, 2, 3, 4, 5],
      daySchedules: DEFAULT_DAY_SCHEDULES,
      startTime: '08:00',
      endTime: '20:00',
      bufferMinutes: 10,
      vehicleSwitchBufferMinutes: 20,
      defaultLessonDurationMin: 45,
      federalState: 'BY',
      b197ManualFromLesson: 5,
      b197ManualLessonCount: 10,
      routingSettings: DEFAULT_ROUTING,
      inactiveStudentRetentionMonths: null,
      autoDeleteInactiveStudents: false,
    };
  }

  return {
    instructorId: row.instructor_id,
    activeDays: row.active_days ?? [1, 2, 3, 4, 5],
    daySchedules: row.day_schedules ?? DEFAULT_DAY_SCHEDULES,
    startTime: normalizePgTime(String(row.start_time)),
    endTime: normalizePgTime(String(row.end_time)),
    bufferMinutes: row.buffer_minutes,
    vehicleSwitchBufferMinutes: row.vehicle_switch_buffer_minutes,
    defaultLessonDurationMin: row.default_lesson_duration_min,
    federalState: row.federal_state || 'BY',
    b197ManualFromLesson: row.b197_manual_from_lesson,
    b197ManualLessonCount: row.b197_manual_lesson_count,
    routingSettings: row.routing_settings ?? DEFAULT_ROUTING,
    inactiveStudentRetentionMonths: row.inactive_student_retention_months ?? null,
    autoDeleteInactiveStudents: Boolean(row.auto_delete_inactive_students),
  };
}

export async function loadInstructorVehicles(
  instructorId: string,
  db: pg.Pool | pg.PoolClient = getPool(),
): Promise<VehicleDto[]> {
  const res = await db.query<{
    id: string;
    instructor_id: string;
    code: string;
    label: string;
    vehicle_type: VehicleType | null;
    transmission: TransmissionType;
    compatible_classes: LicenseClass[] | null;
    home_location: string | null;
    home_branch_id: string | null;
    used_privately: boolean | null;
    is_default_for_transmission: boolean;
    is_active: boolean;
    color: string;
  }>(
    'SELECT * FROM vehicles WHERE instructor_id = $1 ORDER BY vehicle_type ASC, is_default_for_transmission DESC, code ASC',
    [instructorId],
  );

  return res.rows.map((r) => ({
    id: r.id,
    instructorId: r.instructor_id,
    code: r.code,
    label: r.label,
    vehicleType:
      r.vehicle_type ?? (r.transmission === 'automatic' ? 'car_automatic' : 'car_manual'),
    transmission: r.transmission,
    compatibleClasses:
      Array.isArray(r.compatible_classes) && r.compatible_classes.length > 0
        ? r.compatible_classes
        : r.transmission === 'automatic'
          ? ['B78', 'B197']
          : ['B', 'B197'],
    homeLocation: r.home_location ?? '',
    homeBranchId: r.home_branch_id ?? null,
    usedPrivately: Boolean(r.used_privately),
    isDefaultForTransmission: r.is_default_for_transmission,
    isActive: r.is_active,
    color: r.color,
  }));
}

export async function loadInstructorBranches(
  instructorId: string,
  db: pg.Pool | pg.PoolClient = getPool(),
): Promise<BranchDto[]> {
  const res = await db.query<{
    id: string;
    instructor_id: string;
    name: string;
    street: string;
    postal_code: string;
    city: string;
    lat: number | null;
    lng: number | null;
    color: string;
    is_default_start: boolean;
    is_default_end: boolean;
    is_active: boolean;
  }>('SELECT * FROM branches WHERE instructor_id = $1 ORDER BY is_default_start DESC, name ASC', [
    instructorId,
  ]);

  return res.rows.map((r) => ({
    id: r.id,
    instructorId: r.instructor_id,
    name: r.name,
    street: r.street,
    postalCode: r.postal_code,
    city: r.city,
    lat: r.lat,
    lng: r.lng,
    color: r.color,
    isDefaultStart: r.is_default_start,
    isDefaultEnd: r.is_default_end,
    isActive: r.is_active,
  }));
}

export async function loadInstructorBlockedPeriods(
  instructorId: string,
  db: pg.Pool | pg.PoolClient = getPool(),
): Promise<BlockedPeriodDto[]> {
  const res = await db.query<{
    id: string;
    instructor_id: string;
    start_date: string;
    end_date: string;
    reason: 'vacation' | 'holiday' | 'other';
    label: string;
  }>('SELECT * FROM blocked_periods WHERE instructor_id = $1 ORDER BY start_date ASC', [
    instructorId,
  ]);

  return res.rows.map((r) => ({
    id: r.id,
    instructorId: r.instructor_id,
    startDate: String(r.start_date).slice(0, 10),
    endDate: String(r.end_date).slice(0, 10),
    reason: r.reason,
    label: r.label,
  }));
}

export async function loadInstructorStudents(
  instructorId: string,
  vehicles?: VehicleDto[],
  workRules?: WorkRulesDto,
  db: pg.Pool | pg.PoolClient = getPool(),
): Promise<StudentDto[]> {
  const vList = vehicles ?? (await loadInstructorVehicles(instructorId, db));
  const rules = workRules ?? (await loadInstructorWorkRules(instructorId, db));

  const stuRes = await db.query<{
    id: string;
    instructor_id: string;
    email: string | null;
    password_hash: string | null;
    full_name: string;
    short_code: string | null;
    phone: string | null;
    home_street: string | null;
    home_postal_code: string | null;
    home_city: string | null;
    home_lat: number | null;
    home_lng: number | null;
    default_branch_id: string | null;
    license_class: LicenseClass;
    completed_lessons_count: number;
    completed_regular_units: number | null;
    completed_overland_units: number | null;
    completed_highway_units: number | null;
    completed_night_units: number | null;
    completed_special_units: number | null;
    b197_switch_at_lesson: number | null;
    vehicle_override_id: string | null;
    secondary_vehicle_override_id: string | null;
    transmission_override: TransmissionType | null;
    desired_lessons_per_week: number;
    lesson_duration_min: number;
    student_status: StudentStatus;
    account_status?: AccountStatus;
    activated_at?: Date | string | null;
    invite_delivery_status?: InviteDeliveryStatus | null;
    invite_delivery_error?: string | null;
    invite_last_sent_at?: Date | string | null;
    reminder_emails_enabled?: boolean;
    notes: string | null;
    is_active: boolean;
  }>(
    "SELECT * FROM users WHERE instructor_id = $1 AND role = 'student' ORDER BY full_name ASC",
    [instructorId],
  );

  const studentIds = stuRes.rows.map((s) => s.id);
  const availByStudent = new Map<string, AvailabilitySlotDto[]>();
  const activeInviteByStudent = new Map<string, { token: string; expiresAt: string }>();

  if (studentIds.length > 0) {
    const [avRes, invRes] = await Promise.all([
      db.query<{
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
      }>(
        'SELECT * FROM student_availabilities WHERE student_id = ANY($1::uuid[]) ORDER BY specific_date ASC NULLS LAST, day_of_week ASC NULLS LAST, start_time ASC',
        [studentIds],
      ),
      db.query<{
        student_id: string;
        token_encrypted: string | null;
        expires_at: Date | string;
      }>(
        `SELECT DISTINCT ON (student_id) student_id, token_encrypted, expires_at
           FROM student_invites
          WHERE student_id = ANY($1::uuid[])
            AND used_at IS NULL
            AND expires_at > NOW()
          ORDER BY student_id, created_at DESC`,
        [studentIds],
      ),
    ]);

    for (const a of avRes.rows) {
      const slot: AvailabilitySlotDto = {
        id: a.id,
        studentId: a.student_id,
        dayOfWeek: a.day_of_week,
        specificDate: a.specific_date ? String(a.specific_date).slice(0, 10) : null,
        startTime: normalizePgTime(String(a.start_time)),
        endTime: normalizePgTime(String(a.end_time)),
        pickupOverrideAddress: a.pickup_override_address,
        pickupOverrideLat: a.pickup_override_lat ?? null,
        pickupOverrideLng: a.pickup_override_lng ?? null,
        isExclusion: a.is_exclusion,
        note: a.note,
      };
      const arr = availByStudent.get(a.student_id) ?? [];
      arr.push(slot);
      availByStudent.set(a.student_id, arr);
    }

    for (const inv of invRes.rows) {
      if (!inv.token_encrypted) continue;
      try {
        const plainToken = decryptSecret(inv.token_encrypted);
        activeInviteByStudent.set(inv.student_id, {
          token: plainToken,
          expiresAt:
            inv.expires_at instanceof Date
              ? inv.expires_at.toISOString()
              : String(inv.expires_at),
        });
      } catch {
        // Legacy or unreadable token stays hidden; instructor can regenerate one
      }
    }
  }

  return stuRes.rows.map((r) => {
    const completedRegular = r.completed_regular_units ?? r.completed_lessons_count ?? 0;
    const nextLessonVehicle = resolveRequiredVehicle({
      student: {
        licenseClass: r.license_class,
        completedLessonsCount: completedRegular,
        completedRegularUnits: completedRegular,
        b197SwitchAtLesson: r.b197_switch_at_lesson,
        vehicleOverrideId: r.vehicle_override_id,
        secondaryVehicleOverrideId: r.secondary_vehicle_override_id,
        transmissionOverride: r.transmission_override,
      },
      vehicles: vList,
      rules,
    });

    return {
      id: r.id,
      instructorId: r.instructor_id,
      email: r.email,
      hasLogin: Boolean(r.email && r.password_hash),
      fullName: r.full_name,
      shortCode: r.short_code,
      phone: r.phone,
      homeStreet: r.home_street ?? '',
      homePostalCode: r.home_postal_code ?? '',
      homeCity: r.home_city ?? '',
      homeLat: r.home_lat,
      homeLng: r.home_lng,
      defaultBranchId: r.default_branch_id,
      licenseClass: r.license_class,
      completedLessonsCount: completedRegular,
      completedRegularUnits: completedRegular,
      completedOverlandUnits: r.completed_overland_units ?? 0,
      completedHighwayUnits: r.completed_highway_units ?? 0,
      completedNightUnits: r.completed_night_units ?? 0,
      completedSpecialUnits: r.completed_special_units ?? 0,
      b197SwitchAtLesson: r.b197_switch_at_lesson ?? null,
      vehicleOverrideId: r.vehicle_override_id,
      secondaryVehicleOverrideId: r.secondary_vehicle_override_id ?? null,
      transmissionOverride: r.transmission_override,
      desiredLessonsPerWeek: r.desired_lessons_per_week,
      lessonDurationMin: r.lesson_duration_min,
      studentStatus: r.student_status,
      accountStatus:
        r.account_status ??
        (!r.is_active ? 'disabled' : r.password_hash ? 'active' : 'pending_activation'),
      activatedAt: r.activated_at ? new Date(r.activated_at).toISOString() : null,
      inviteDeliveryStatus: r.invite_delivery_status ?? null,
      inviteDeliveryError: r.invite_delivery_error ?? null,
      inviteLastSentAt: r.invite_last_sent_at ? new Date(r.invite_last_sent_at).toISOString() : null,
      activeInviteToken: activeInviteByStudent.get(r.id)?.token ?? null,
      activeInviteExpiresAt: activeInviteByStudent.get(r.id)?.expiresAt ?? null,
      reminderEmailsEnabled: r.reminder_emails_enabled ?? true,
      notes: r.notes,
      isActive: r.is_active,
      availabilities: availByStudent.get(r.id) ?? [],
      nextLessonVehicle,
      requiredSpecialUnits: getRequiredSpecialUnits(r.license_class),
    };
  });
}

function genericVehicleLabel(tx: RideTransmissionType): string {
  if (tx === 'automatic') return 'Automatikfahrzeug';
  if (tx === 'none') return 'Ausbildungsfahrzeug';
  if (tx === 'mixed') return 'Fahrzeugkombination';
  return 'Schaltfahrzeug';
}

export async function loadInstructorLessons(
  instructorId: string,
  vehicles?: VehicleDto[],
  db: pg.Pool | pg.PoolClient = getPool(),
): Promise<PlannedRideDto[]> {
  const vList = vehicles ?? (await loadInstructorVehicles(instructorId, db));
  const vMap = new Map(vList.map((v) => [v.id, v]));

  const res = await db.query<{
    id: string;
    instructor_id: string;
    student_id: string;
    branch_id: string | null;
    vehicle_id: string | null;
    secondary_vehicle_id: string | null;
    transmission: RideTransmissionType;
    category: RideCategory | null;
    lesson_date: string;
    start_time: string;
    end_time: string;
    duration_min: number;
    pickup_type: PlannedRideDto['pickupType'];
    pickup_label: string;
    pickup_address: string;
    pickup_lat: number | null;
    pickup_lng: number | null;
    dropoff_type: PlannedRideDto['dropoffType'];
    dropoff_label: string;
    dropoff_address: string;
    dropoff_lat: number | null;
    dropoff_lng: number | null;
    estimated_deadhead_min: number;
    estimated_deadhead_km: number;
    status: PlannedRideDto['status'];
    cancellation_reason?: string | null;
    cancelled_at?: Date | string | null;
    ai_note: string | null;
    source: 'manual' | 'ai';
  }>(
    'SELECT * FROM planned_rides WHERE instructor_id = $1 ORDER BY lesson_date ASC, start_time ASC',
    [instructorId],
  );

  return res.rows.map((r) => {
    const veh = r.vehicle_id ? vMap.get(r.vehicle_id) : undefined;
    const secVeh = r.secondary_vehicle_id ? vMap.get(r.secondary_vehicle_id) : undefined;
    const fallbackLabel = genericVehicleLabel(r.transmission);
    return {
      id: r.id,
      instructorId: r.instructor_id,
      studentId: r.student_id,
      branchId: r.branch_id,
      vehicleId: r.vehicle_id,
      secondaryVehicleId: r.secondary_vehicle_id ?? null,
      transmission: r.transmission,
      vehicleCode: veh?.code ?? fallbackLabel,
      vehicleLabel: veh?.label ?? fallbackLabel,
      secondaryVehicleCode: secVeh?.code ?? null,
      secondaryVehicleLabel: secVeh?.label ?? null,
      category: r.category ?? 'regular',
      date: String(r.lesson_date).slice(0, 10),
      startTime: normalizePgTime(r.start_time),
      endTime: normalizePgTime(r.end_time),
      durationMin: r.duration_min,
      pickupType: r.pickup_type,
      pickupLabel: sanitizeLegacyCustomLabel(r.pickup_label, r.pickup_address),
      pickupAddress: r.pickup_address,
      pickupLat: r.pickup_lat,
      pickupLng: r.pickup_lng,
      dropoffType: r.dropoff_type,
      dropoffLabel: sanitizeLegacyCustomLabel(r.dropoff_label, r.dropoff_address),
      dropoffAddress: r.dropoff_address,
      dropoffLat: r.dropoff_lat,
      dropoffLng: r.dropoff_lng,
      estimatedDeadheadMin: r.estimated_deadhead_min,
      estimatedDeadheadKm: r.estimated_deadhead_km,
      status: r.status,
      cancellationReason: r.cancellation_reason ?? null,
      cancelledAt: r.cancelled_at ? new Date(r.cancelled_at).toISOString() : null,
      aiNote: sanitizeLegacyCustomNote(r.ai_note, r.pickup_address, r.dropoff_address),
      source: r.source,
    };
  });
}

export async function loadInstructorProfile(
  instructorId: string,
  db: pg.Pool | pg.PoolClient = getPool(),
): Promise<InstructorProfileDto> {
  const res = await db.query<{
    id: string;
    full_name: string;
    email: string | null;
    home_street: string;
    home_postal_code: string;
    home_city: string;
    home_lat: number | null;
    home_lng: number | null;
    reminders_master_enabled?: boolean;
    reminder_offset_hours?: number;
    notify_on_student_cancel?: boolean;
    min_cancel_notice_hours?: number;
    notify_student_on_lesson_created?: boolean;
  }>(
    `SELECT id, full_name, email, home_street, home_postal_code, home_city, home_lat, home_lng,
            reminders_master_enabled, reminder_offset_hours, notify_on_student_cancel,
            min_cancel_notice_hours, notify_student_on_lesson_created
     FROM users
     WHERE id = $1 AND role = 'instructor'`,
    [instructorId],
  );

  const row = res.rows[0];
  if (!row) {
    return {
      id: instructorId,
      fullName: '',
      email: null,
      homeStreet: '',
      homePostalCode: '',
      homeCity: '',
      homeLat: null,
      homeLng: null,
      remindersMasterEnabled: true,
      reminderOffsetHours: 12,
      notifyOnStudentCancel: true,
      minCancelNoticeHours: 24,
      notifyStudentOnLessonCreated: false,
    };
  }

  return {
    id: row.id,
    fullName: row.full_name ?? '',
    email: row.email ?? null,
    homeStreet: row.home_street ?? '',
    homePostalCode: row.home_postal_code ?? '',
    homeCity: row.home_city ?? '',
    homeLat: row.home_lat ?? null,
    homeLng: row.home_lng ?? null,
    remindersMasterEnabled: row.reminders_master_enabled ?? true,
    reminderOffsetHours: row.reminder_offset_hours ?? 12,
    notifyOnStudentCancel: row.notify_on_student_cancel ?? true,
    minCancelNoticeHours: row.min_cancel_notice_hours ?? 24,
    notifyStudentOnLessonCreated: row.notify_student_on_lesson_created ?? false,
  };
}

export async function loadInstructorWorkspace(
  instructorId: string,
  db: pg.Pool | pg.PoolClient = getPool(),
): Promise<InstructorWorkspaceDto> {
  const [instructorProfile, branches, vehicles, workRules, blockedPeriods] = await Promise.all([
    loadInstructorProfile(instructorId, db),
    loadInstructorBranches(instructorId, db),
    loadInstructorVehicles(instructorId, db),
    loadInstructorWorkRules(instructorId, db),
    loadInstructorBlockedPeriods(instructorId, db),
  ]);
  const [students, lessons] = await Promise.all([
    loadInstructorStudents(instructorId, vehicles, workRules, db),
    loadInstructorLessons(instructorId, vehicles, db),
  ]);

  return {
    instructorProfile,
    branches,
    vehicles,
    workRules,
    blockedPeriods,
    students,
    lessons,
  };
}
