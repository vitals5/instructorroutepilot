import type pg from 'pg';
import { getPool, withTransaction } from '../db.js';
import type {
  BranchDto,
  LicenseClass,
  OpenBookingSlotDto,
  OpenBookingSlotStatus,
  PlannedRideDto,
  RideCategory,
  SlotRequestDto,
  SlotRequestFeasibilityDto,
  SlotRequestStatus,
  StudentDto,
  TrafficProfileDto,
  VehicleDto,
  WorkRulesDto,
} from '../types.js';
import { recordSecurityAuditEvent } from './audit.js';
import { loadSchoolCancellationPolicy } from './cancellationPolicies.js';
import { ScheduleConflictError, checkRideConflictsTx } from './conflicts.js';
import {
  formatDateDe,
  minutesToTime,
  normalizePgTime,
  rangesOverlap,
  timeToMinutes,
  todayBerlinIso,
} from './dateUtils.js';
import {
  branchToLocation,
  estimateLocationTravelWithTraffic,
  formatAddress,
  type LocationDescriptor,
  studentHomeToLocation,
} from './distance.js';
import {
  checkFahrlgDailyLimitTx,
  evaluateInstructorDayFahrlg,
  loadSchoolFahrlgConfig,
} from './fahrlgCompliance.js';
import { getDefaultLessonTopicForCategory } from './lessonTopics.js';
import {
  enqueueRideCreatedNotice,
  syncRideReminderJob,
  triggerNotificationWorkerSoon,
} from './notifications.js';
import { geocodeFreeformAddressServer } from './routing.js';
import {
  loadSchoolHolidayPeriods,
  loadSchoolTrafficProfile,
} from './trafficProfiles.js';
import { isRideActiveStatus, isStudentTrainingActive } from './trainingRules.js';
import { resolveRequiredVehicle } from './vehicles.js';
import {
  buildSlotRequestPushPayload,
  dispatchPushToUserSubscriptions,
  getVapidConfig,
} from './webPush.js';
import {
  loadInstructorBranches,
  loadInstructorStudents,
  loadInstructorVehicles,
  loadInstructorWorkRules,
  loadSchoolLessons,
} from './workspace.js';

interface RawOpenSlotRow {
  id: string;
  school_id: string;
  instructor_id: string;
  instructor_name?: string | null;
  branch_id: string | null;
  branch_name?: string | null;
  vehicle_id: string | null;
  vehicle_code?: string | null;
  vehicle_label?: string | null;
  vehicle_transmission?: PlannedRideDto['transmission'] | null;
  secondary_vehicle_id: string | null;
  slot_date: Date | string;
  start_time: string;
  end_time: string;
  duration_min: number;
  category: string;
  allowed_license_classes?: LicenseClass[] | null;
  pickup_note: string | null;
  status: OpenBookingSlotStatus;
  booked_by_student_id: string | null;
  booked_by_student_name?: string | null;
  booked_ride_id: string | null;
  booked_at: Date | string | null;
  created_at: Date | string;
}

interface RawSlotRequestRow {
  id: string;
  school_id: string;
  student_id: string;
  student_name?: string | null;
  student_license_class?: LicenseClass | null;
  instructor_id: string | null;
  instructor_name?: string | null;
  requested_date: Date | string;
  window_start: string;
  window_end: string;
  preferred_duration_min: number;
  category: string;
  pickup_type: SlotRequestDto['pickupType'];
  pickup_label: string | null;
  pickup_address: string | null;
  pickup_lat: number | null;
  pickup_lng: number | null;
  student_note: string | null;
  status: SlotRequestStatus;
  decided_by_user_id: string | null;
  decided_at: Date | string | null;
  decision_note: string | null;
  created_ride_id: string | null;
  created_at: Date | string;
}

function toIsoDate(raw: Date | string): string {
  return raw instanceof Date ? raw.toISOString().slice(0, 10) : String(raw).slice(0, 10);
}

function mapOpenSlotRow(r: RawOpenSlotRow): OpenBookingSlotDto {
  return {
    id: r.id,
    schoolId: r.school_id,
    instructorId: r.instructor_id,
    instructorName: r.instructor_name ?? null,
    branchId: r.branch_id,
    branchName: r.branch_name ?? null,
    vehicleId: r.vehicle_id,
    vehicleCode: r.vehicle_code ?? null,
    vehicleLabel: r.vehicle_label ?? null,
    vehicleTransmission: r.vehicle_transmission ?? null,
    secondaryVehicleId: r.secondary_vehicle_id,
    slotDate: toIsoDate(r.slot_date),
    startTime: normalizePgTime(String(r.start_time)),
    endTime: normalizePgTime(String(r.end_time)),
    durationMin: Number(r.duration_min),
    category: (r.category as RideCategory) || 'regular',
    allowedLicenseClasses:
      Array.isArray(r.allowed_license_classes) && r.allowed_license_classes.length > 0
        ? r.allowed_license_classes
        : null,
    pickupNote: r.pickup_note ?? null,
    status: r.status,
    bookedByStudentId: r.booked_by_student_id ?? null,
    bookedByStudentName: r.booked_by_student_name ?? null,
    bookedRideId: r.booked_ride_id ?? null,
    bookedAt: r.booked_at ? new Date(r.booked_at).toISOString() : null,
    createdAt: new Date(r.created_at).toISOString(),
  };
}

function mapSlotRequestRow(r: RawSlotRequestRow): SlotRequestDto {
  return {
    id: r.id,
    schoolId: r.school_id,
    studentId: r.student_id,
    studentName: r.student_name ?? undefined,
    studentLicenseClass: r.student_license_class ?? undefined,
    instructorId: r.instructor_id,
    instructorName: r.instructor_name ?? null,
    requestedDate: toIsoDate(r.requested_date),
    windowStart: normalizePgTime(String(r.window_start)),
    windowEnd: normalizePgTime(String(r.window_end)),
    preferredDurationMin: Number(r.preferred_duration_min),
    category: (r.category as RideCategory) || 'regular',
    pickupType: r.pickup_type || 'home',
    pickupLabel: r.pickup_label ?? null,
    pickupAddress: r.pickup_address ?? null,
    pickupLat: r.pickup_lat ?? null,
    pickupLng: r.pickup_lng ?? null,
    studentNote: r.student_note ?? null,
    status: r.status,
    decidedByUserId: r.decided_by_user_id ?? null,
    decidedAt: r.decided_at ? new Date(r.decided_at).toISOString() : null,
    decisionNote: r.decision_note ?? null,
    createdRideId: r.created_ride_id ?? null,
    createdAt: new Date(r.created_at).toISOString(),
  };
}

function isStudentEligibleForOpenSlot(params: {
  slot: OpenBookingSlotDto;
  student: StudentDto;
  vehicles: VehicleDto[];
  workRules: WorkRulesDto;
  schoolLessons: PlannedRideDto[];
}): boolean {
  const { slot, student, vehicles, workRules, schoolLessons } = params;
  if (!isStudentTrainingActive(student)) return false;
  if (
    slot.allowedLicenseClasses &&
    slot.allowedLicenseClasses.length > 0 &&
    !slot.allowedLicenseClasses.includes(student.licenseClass)
  ) {
    return false;
  }

  const slotStart = timeToMinutes(slot.startTime);
  const slotEnd = timeToMinutes(slot.endTime);
  const hasOverlapRide = schoolLessons.some(
    (l) =>
      l.studentId === student.id &&
      l.date === slot.slotDate &&
      isRideActiveStatus(l.status) &&
      rangesOverlap(slotStart, slotEnd, timeToMinutes(l.startTime), timeToMinutes(l.endTime)),
  );
  if (hasOverlapRide) return false;

  if (slot.vehicleId) {
    const slotVeh = vehicles.find((v) => v.id === slot.vehicleId);
    if (!slotVeh || !slotVeh.isActive) return false;
    if (!slotVeh.compatibleClasses.includes(student.licenseClass)) return false;
    const reqVeh = resolveRequiredVehicle({
      student,
      vehicles,
      rules: workRules,
      category: slot.category,
      targetInstructorId: slot.instructorId,
    });
    if (
      (reqVeh.transmission === 'automatic' || reqVeh.transmission === 'manual') &&
      slotVeh.transmission !== 'none' &&
      slotVeh.transmission !== reqVeh.transmission
    ) {
      return false;
    }
  }
  return true;
}

async function dispatchStaffSlotNotificationPush(params: {
  schoolId: string;
  instructorId: string | null;
  kind: 'created' | 'booked';
  slotRequestId?: string;
  rideId?: string;
  date: string;
  startTime: string;
  endTime: string;
  db?: pg.Pool | pg.PoolClient;
}): Promise<number> {
  const vapid = getVapidConfig();
  if (!vapid.configured) return 0;
  const db = params.db ?? getPool();
  try {
    const recipRes = await db.query<{ id: string }>(
      `SELECT DISTINCT u.id
         FROM users u
         JOIN push_subscriptions ps ON ps.user_id = u.id AND ps.is_active = TRUE
        WHERE u.school_id = $1
          AND u.is_active = TRUE
          AND (
            ($2::uuid IS NOT NULL AND u.id = $2)
            OR u.role IN ('dispatcher', 'school_admin')
          )`,
      [params.schoolId, params.instructorId],
    );
    if (recipRes.rows.length === 0) return 0;
    const payload = buildSlotRequestPushPayload({
      kind: params.kind,
      slotRequestId: params.slotRequestId,
      rideId: params.rideId,
      instructorId: params.instructorId,
      date: params.date,
      startTime: params.startTime,
      endTime: params.endTime,
    });
    let sent = 0;
    for (const r of recipRes.rows) {
      const res = await dispatchPushToUserSubscriptions({
        userId: String(r.id),
        payload,
        db,
        vapidConfig: vapid,
      }).catch(() => ({ sentCount: 0 }));
      sent += res.sentCount;
    }
    return sent;
  } catch {
    return 0;
  }
}

export async function listOpenBookingSlots(params: {
  schoolId: string;
  instructorId?: string | null;
  includePast?: boolean;
  db?: pg.Pool | pg.PoolClient;
}): Promise<OpenBookingSlotDto[]> {
  const db = params.db ?? getPool();
  const minDate = params.includePast ? '2000-01-01' : todayBerlinIso();
  const res = await db.query<RawOpenSlotRow>(
    `SELECT obs.*,
            inst.full_name AS instructor_name,
            b.name AS branch_name,
            v.code AS vehicle_code,
            v.label AS vehicle_label,
            v.transmission AS vehicle_transmission,
            stu.full_name AS booked_by_student_name
       FROM open_booking_slots obs
       LEFT JOIN users inst ON inst.id = obs.instructor_id
       LEFT JOIN branches b ON b.id = obs.branch_id
       LEFT JOIN vehicles v ON v.id = obs.vehicle_id
       LEFT JOIN users stu ON stu.id = obs.booked_by_student_id
      WHERE obs.school_id = $1
        AND obs.slot_date >= $2::date
        AND ($3::uuid IS NULL OR obs.instructor_id = $3)
      ORDER BY obs.slot_date ASC, obs.start_time ASC`,
    [params.schoolId, minDate, params.instructorId ?? null],
  );
  return res.rows.map(mapOpenSlotRow);
}

export async function listStudentEligibleOpenBookingSlots(params: {
  schoolId: string;
  studentId: string;
  db?: pg.Pool | pg.PoolClient;
}): Promise<OpenBookingSlotDto[]> {
  const db = params.db ?? getPool();
  const today = todayBerlinIso();
  const [rawSlots, vehicles, students, schoolLessons] = await Promise.all([
    db.query<RawOpenSlotRow>(
      `SELECT obs.*,
              inst.full_name AS instructor_name,
              b.name AS branch_name,
              v.code AS vehicle_code,
              v.label AS vehicle_label,
              v.transmission AS vehicle_transmission
         FROM open_booking_slots obs
         LEFT JOIN users inst ON inst.id = obs.instructor_id
         LEFT JOIN branches b ON b.id = obs.branch_id
         LEFT JOIN vehicles v ON v.id = obs.vehicle_id
        WHERE obs.school_id = $1
          AND obs.status = 'open'
          AND obs.slot_date >= $2::date
        ORDER BY obs.slot_date ASC, obs.start_time ASC`,
      [params.schoolId, today],
    ),
    loadInstructorVehicles(params.schoolId, db),
    loadInstructorStudents(params.schoolId, undefined, undefined, db),
    loadSchoolLessons(params.schoolId, undefined, db),
  ]);

  const student = students.find((s) => s.id === params.studentId);
  if (!student) return [];

  const slots = rawSlots.rows.map(mapOpenSlotRow);
  const rulesCache = new Map<string, WorkRulesDto>();
  const eligible: OpenBookingSlotDto[] = [];
  for (const slot of slots) {
    let rules = rulesCache.get(slot.instructorId);
    if (!rules) {
      rules = await loadInstructorWorkRules(slot.instructorId, db);
      rulesCache.set(slot.instructorId, rules);
    }
    if (
      isStudentEligibleForOpenSlot({
        slot,
        student,
        vehicles,
        workRules: rules,
        schoolLessons,
      })
    ) {
      eligible.push(slot);
    }
  }
  return eligible;
}

export async function createOpenBookingSlot(params: {
  schoolId: string;
  instructorId: string;
  callerUserId: string;
  callerIp: string;
  input: {
    slotDate: string;
    startTime: string;
    endTime: string;
    branchId?: string | null;
    vehicleId?: string | null;
    secondaryVehicleId?: string | null;
    category: RideCategory;
    allowedLicenseClasses?: LicenseClass[] | null;
    pickupNote?: string | null;
  };
}): Promise<OpenBookingSlotDto> {
  const { input } = params;
  const today = todayBerlinIso();
  if (input.slotDate < today) {
    throw Object.assign(new Error('Datum für einen offenen Buchungs-Slot darf nicht in der Vergangenheit liegen.'), {
      statusCode: 400,
    });
  }
  const durationMin = timeToMinutes(input.endTime) - timeToMinutes(input.startTime);
  if (durationMin < 30 || durationMin > 240) {
    throw Object.assign(new Error('Dauer des offenen Buchungs-Slots muss zwischen 30 und 240 Min. liegen.'), {
      statusCode: 400,
    });
  }

  const vehicles = await loadInstructorVehicles(params.schoolId);
  let resolvedVehicleId = input.vehicleId ?? null;
  if (resolvedVehicleId) {
    if (!vehicles.some((v) => v.id === resolvedVehicleId && v.isActive)) {
      throw Object.assign(new Error('Ausgewähltes Fahrzeug gehört nicht zu dieser Fahrschule.'), {
        statusCode: 400,
      });
    }
  } else {
    resolvedVehicleId =
      vehicles.find((v) => v.isActive && v.defaultInstructorId === params.instructorId)?.id ??
      vehicles.find((v) => v.isActive)?.id ??
      null;
  }

  const created = await withTransaction(async (client) => {
    const existingSlotsRes = await client.query<RawOpenSlotRow>(
      `SELECT * FROM open_booking_slots
        WHERE school_id = $1
          AND slot_date = $2::date
          AND status = 'open'`,
      [params.schoolId, input.slotDate],
    );
    const candStart = timeToMinutes(input.startTime);
    const candEnd = timeToMinutes(input.endTime);
    for (const ex of existingSlotsRes.rows) {
      const exStart = timeToMinutes(normalizePgTime(String(ex.start_time)));
      const exEnd = timeToMinutes(normalizePgTime(String(ex.end_time)));
      if (!rangesOverlap(candStart, candEnd, exStart, exEnd)) continue;
      if (ex.instructor_id === params.instructorId) {
        throw new ScheduleConflictError(
          'INSTRUCTOR_CONFLICT',
          'Für diesen Zeitraum existiert bereits ein offener Buchungs-Slot des Fahrlehrers.',
        );
      }
      if (resolvedVehicleId && (ex.vehicle_id === resolvedVehicleId || ex.secondary_vehicle_id === resolvedVehicleId)) {
        throw new ScheduleConflictError(
          'VEHICLE_CONFLICT',
          'Das ausgewählte Fahrzeug ist in diesem Zeitraum bereits in einem offenen Buchungs-Slot reserviert.',
        );
      }
    }

    await checkRideConflictsTx(client, {
      schoolId: params.schoolId,
      candidates: [
        {
          instructorId: params.instructorId,
          studentId: '00000000-0000-0000-0000-000000000000',
          vehicleId: resolvedVehicleId,
          secondaryVehicleId: input.secondaryVehicleId ?? null,
          date: input.slotDate,
          startTime: input.startTime,
          endTime: input.endTime,
          status: 'confirmed',
        },
      ],
    });

    await checkFahrlgDailyLimitTx(client, {
      schoolId: params.schoolId,
      candidates: [
        {
          instructorId: params.instructorId,
          date: input.slotDate,
          startTime: input.startTime,
          endTime: input.endTime,
          durationMin,
          category: input.category,
          status: 'confirmed',
        },
      ],
    });

    const ins = await client.query<RawOpenSlotRow>(
      `INSERT INTO open_booking_slots (
         school_id, instructor_id, branch_id, vehicle_id, secondary_vehicle_id,
         slot_date, start_time, end_time, duration_min, category,
         allowed_license_classes, pickup_note, status, created_by_user_id
       ) VALUES ($1,$2,$3,$4,$5,$6::date,$7::time,$8::time,$9,$10,$11,$12,'open',$13)
       RETURNING *`,
      [
        params.schoolId,
        params.instructorId,
        input.branchId ?? null,
        resolvedVehicleId,
        input.secondaryVehicleId ?? null,
        input.slotDate,
        input.startTime,
        input.endTime,
        durationMin,
        input.category,
        input.allowedLicenseClasses && input.allowedLicenseClasses.length > 0
          ? input.allowedLicenseClasses
          : null,
        input.pickupNote?.trim() || null,
        params.callerUserId,
      ],
    );
    return mapOpenSlotRow(ins.rows[0]);
  });

  await recordSecurityAuditEvent({
    eventType: 'OPEN_BOOKING_SLOT_CREATED',
    userId: params.callerUserId,
    ip: params.callerIp,
    details: {
      schoolId: params.schoolId,
      slotId: created.id,
      slotDate: created.slotDate,
      startTime: created.startTime,
      endTime: created.endTime,
    },
  });

  const veh = resolvedVehicleId ? vehicles.find((v) => v.id === resolvedVehicleId) : undefined;
  return {
    ...created,
    vehicleCode: veh?.code ?? null,
    vehicleLabel: veh?.label ?? null,
    vehicleTransmission: veh?.transmission ?? null,
  };
}

export async function deleteOpenBookingSlot(params: {
  schoolId: string;
  slotId: string;
  restrictToInstructorId?: string | null;
}): Promise<void> {
  const res = await getPool().query<{
    id: string;
    instructor_id: string;
    status: OpenBookingSlotStatus;
  }>(
    'SELECT id, instructor_id, status FROM open_booking_slots WHERE id = $1 AND school_id = $2 LIMIT 1',
    [params.slotId, params.schoolId],
  );
  if (res.rowCount === 0) {
    throw Object.assign(new Error('Offener Buchungs-Slot nicht gefunden.'), { statusCode: 404 });
  }
  if (
    params.restrictToInstructorId &&
    res.rows[0].instructor_id !== params.restrictToInstructorId
  ) {
    throw Object.assign(
      new Error('Keine Berechtigung für den Buchungs-Slot eines anderen Fahrlehrers.'),
      { statusCode: 403 },
    );
  }
  if (res.rows[0].status === 'booked') {
    throw Object.assign(
      new Error('Dieser Buchungs-Slot wurde bereits von einem Fahrschüler verbindlich gebucht.'),
      { statusCode: 409 },
    );
  }
  await getPool().query('DELETE FROM open_booking_slots WHERE id = $1 AND school_id = $2', [
    params.slotId,
    params.schoolId,
  ]);
}

export async function bookOpenBookingSlotAtomic(params: {
  schoolId: string;
  studentId: string;
  slotId: string;
  callerIp: string;
}): Promise<{ rideId: string; slot: OpenBookingSlotDto }> {
  const txRes = await withTransaction(async (client) => {
    const slotRes = await client.query<RawOpenSlotRow>(
      `SELECT * FROM open_booking_slots
        WHERE id = $1 AND school_id = $2
        FOR UPDATE`,
      [params.slotId, params.schoolId],
    );
    const rawSlot = slotRes.rows[0];
    if (!rawSlot) {
      throw Object.assign(new Error('Offener Buchungs-Slot nicht gefunden.'), { statusCode: 404 });
    }
    if (rawSlot.status !== 'open') {
      throw new ScheduleConflictError(
        'INSTRUCTOR_CONFLICT',
        'Dieser offene Buchungs-Slot wurde leider bereits vergeben.',
      );
    }

    const slot = mapOpenSlotRow(rawSlot);
    if (slot.slotDate < todayBerlinIso()) {
      throw Object.assign(new Error('Dieser Buchungs-Slot liegt bereits in der Vergangenheit.'), {
        statusCode: 409,
      });
    }

    const [vehicles, branches, workRules, students] = await Promise.all([
      loadInstructorVehicles(params.schoolId, client),
      loadInstructorBranches(params.schoolId, client),
      loadInstructorWorkRules(slot.instructorId, client),
      loadInstructorStudents(params.schoolId, undefined, undefined, client, {
        targetInstructorId: slot.instructorId,
      }),
    ]);

    const student = students.find((s) => s.id === params.studentId);
    if (!student || !isStudentTrainingActive(student)) {
      throw Object.assign(new Error('Dein Ausbildungskonto ist für Buchungen derzeit nicht aktiv.'), {
        statusCode: 403,
      });
    }

    if (
      slot.allowedLicenseClasses &&
      slot.allowedLicenseClasses.length > 0 &&
      !slot.allowedLicenseClasses.includes(student.licenseClass)
    ) {
      throw Object.assign(
        new Error('Dieser Buchungs-Slot ist nur für andere Führerscheinklassen freigegeben.'),
        { statusCode: 409 },
      );
    }

    const resolvedVeh = resolveRequiredVehicle({
      student,
      vehicles,
      rules: workRules,
      category: slot.category,
      targetInstructorId: slot.instructorId,
      lessonOverrideVehicleId: slot.vehicleId,
      lessonOverrideSecondaryVehicleId: slot.secondaryVehicleId,
    });
    const effectiveVehId = slot.vehicleId ?? resolvedVeh.vehicleId;
    if (slot.vehicleId) {
      const slotVeh = vehicles.find((v) => v.id === slot.vehicleId);
      if (
        !slotVeh ||
        !slotVeh.compatibleClasses.includes(student.licenseClass) ||
        ((resolvedVeh.transmission === 'automatic' || resolvedVeh.transmission === 'manual') &&
          slotVeh.transmission !== 'none' &&
          slotVeh.transmission !== resolvedVeh.transmission)
      ) {
        throw Object.assign(
          new Error(
            'Das zugewiesene Fahrzeug bzw. Getriebe dieses Slots passt nicht zu deiner aktuellen Ausbildungsphase (z. B. B197).',
          ),
          { statusCode: 409 },
        );
      }
    }

    await checkRideConflictsTx(client, {
      schoolId: params.schoolId,
      candidates: [
        {
          instructorId: slot.instructorId,
          studentId: student.id,
          vehicleId: effectiveVehId,
          secondaryVehicleId: slot.secondaryVehicleId,
          date: slot.slotDate,
          startTime: slot.startTime,
          endTime: slot.endTime,
          status: 'confirmed',
        },
      ],
    });

    await checkFahrlgDailyLimitTx(client, {
      schoolId: params.schoolId,
      candidates: [
        {
          instructorId: slot.instructorId,
          date: slot.slotDate,
          startTime: slot.startTime,
          endTime: slot.endTime,
          durationMin: slot.durationMin,
          category: slot.category,
          status: 'confirmed',
        },
      ],
    });

    const branch =
      (slot.branchId ? branches.find((b) => b.id === slot.branchId) : undefined) ??
      (student.defaultBranchId ? branches.find((b) => b.id === student.defaultBranchId) : undefined);
    const homeAddress = formatAddress({
      street: student.homeStreet,
      postalCode: student.homePostalCode,
      city: student.homeCity,
    });
    const pickupType = branch && !student.homeLat && !student.homeStreet ? 'branch' : 'home';
    const pickupLabel =
      pickupType === 'branch' && branch ? branch.name : `Wohnort ${student.fullName}`;
    const pickupAddr =
      pickupType === 'branch' && branch
        ? formatAddress({ street: branch.street, postalCode: branch.postalCode, city: branch.city })
        : homeAddress;
    const pickupLat = pickupType === 'branch' && branch ? branch.lat : student.homeLat;
    const pickupLng = pickupType === 'branch' && branch ? branch.lng : student.homeLng;

    const rideIns = await client.query<{ id: string }>(
      `INSERT INTO planned_rides (
         school_id, instructor_id, created_by_user_id, student_id, branch_id,
         vehicle_id, secondary_vehicle_id, transmission, category,
         lesson_date, start_time, end_time, duration_min,
         pickup_type, pickup_label, pickup_address, pickup_lat, pickup_lng,
         dropoff_type, dropoff_label, dropoff_address, dropoff_lat, dropoff_lng,
         estimated_deadhead_min, estimated_deadhead_km, status, ai_note, source,
         lesson_topic, is_published, published_at
       ) VALUES (
         $1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,0,0,'confirmed',$24,'manual',$25,TRUE,NOW()
       ) RETURNING id`,
      [
        params.schoolId,
        slot.instructorId,
        student.id,
        student.id,
        branch?.id ?? null,
        effectiveVehId,
        slot.secondaryVehicleId,
        resolvedVeh.transmission,
        slot.category,
        slot.slotDate,
        slot.startTime,
        slot.endTime,
        slot.durationMin,
        pickupType,
        pickupLabel,
        pickupAddr,
        pickupLat,
        pickupLng,
        pickupType,
        pickupLabel,
        pickupAddr,
        pickupLat,
        pickupLng,
        slot.pickupNote ? `Self-Service-Buchung (${slot.pickupNote})` : 'Self-Service-Buchung (Offener Slot)',
        getDefaultLessonTopicForCategory(slot.category, student.licenseClass) ?? null,
      ],
    );
    const rideId = rideIns.rows[0].id;

    const upd = await client.query<RawOpenSlotRow>(
      `UPDATE open_booking_slots
          SET status = 'booked',
              booked_by_student_id = $1,
              booked_ride_id = $2,
              booked_at = NOW(),
              updated_at = NOW()
        WHERE id = $3 AND school_id = $4
        RETURNING *`,
      [student.id, rideId, params.slotId, params.schoolId],
    );

    return { rideId, slot: mapOpenSlotRow(upd.rows[0]) };
  });

  await syncRideReminderJob(txRes.rideId).catch(() => {});
  await enqueueRideCreatedNotice(txRes.rideId, { force: true }).catch(() => {});
  triggerNotificationWorkerSoon();
  await recordSecurityAuditEvent({
    eventType: 'STUDENT_BOOKED_OPEN_SLOT',
    userId: params.studentId,
    ip: params.callerIp,
    details: {
      schoolId: params.schoolId,
      slotId: params.slotId,
      rideId: txRes.rideId,
      slotDate: txRes.slot.slotDate,
    },
  });
  await dispatchStaffSlotNotificationPush({
    schoolId: params.schoolId,
    instructorId: txRes.slot.instructorId,
    kind: 'booked',
    rideId: txRes.rideId,
    date: txRes.slot.slotDate,
    startTime: txRes.slot.startTime,
    endTime: txRes.slot.endTime,
  });

  return txRes;
}

export async function listStudentSlotRequests(params: {
  schoolId: string;
  studentId: string;
  db?: pg.Pool | pg.PoolClient;
}): Promise<SlotRequestDto[]> {
  const db = params.db ?? getPool();
  const res = await db.query<RawSlotRequestRow>(
    `SELECT sr.*, inst.full_name AS instructor_name
       FROM slot_requests sr
       LEFT JOIN users inst ON inst.id = sr.instructor_id
      WHERE sr.school_id = $1 AND sr.student_id = $2
      ORDER BY sr.created_at DESC`,
    [params.schoolId, params.studentId],
  );
  return res.rows.map(mapSlotRequestRow);
}

export async function createStudentSlotRequest(params: {
  schoolId: string;
  studentId: string;
  callerIp: string;
  input: {
    instructorId?: string | null;
    requestedDate: string;
    windowStart: string;
    windowEnd: string;
    preferredDurationMin: number;
    category: RideCategory;
    pickupType: 'home' | 'branch' | 'meeting_point' | 'custom';
    pickupLabel?: string | null;
    pickupAddress?: string | null;
    studentNote?: string | null;
  };
}): Promise<SlotRequestDto> {
  const { input } = params;
  const policyLoaded = await loadSchoolCancellationPolicy(params.schoolId).catch(() => null);
  if (policyLoaded?.hasMigration041 && !policyLoaded.policy.allowStudentSlotRequests) {
    throw Object.assign(
      new Error('Self-Service-Terminwünsche sind von deiner Fahrschule derzeit deaktiviert.'),
      { statusCode: 403 },
    );
  }

  if (input.requestedDate < todayBerlinIso()) {
    throw Object.assign(new Error('Wunschdatum darf nicht in der Vergangenheit liegen.'), {
      statusCode: 400,
    });
  }

  const winMin = timeToMinutes(input.windowEnd) - timeToMinutes(input.windowStart);
  if (winMin < input.preferredDurationMin) {
    throw Object.assign(
      new Error('Das gewünschte Zeitfenster muss mindestens so lang wie die gewünschte Fahrtdauer sein.'),
      { statusCode: 400 },
    );
  }

  const [students, branches] = await Promise.all([
    loadInstructorStudents(params.schoolId),
    loadInstructorBranches(params.schoolId),
  ]);
  const student = students.find((s) => s.id === params.studentId);
  if (!student || !isStudentTrainingActive(student)) {
    throw Object.assign(new Error('Dein Ausbildungskonto ist nicht aktiv.'), { statusCode: 403 });
  }

  const targetInstructorId =
    input.instructorId ?? student.primaryInstructorId ?? student.instructorId ?? null;
  const branch =
    (student.defaultBranchId ? branches.find((b) => b.id === student.defaultBranchId) : undefined) ??
    branches[0];

  let pickupLabel = input.pickupLabel?.trim() || null;
  let pickupAddress = input.pickupAddress?.trim() || null;
  let pickupLat: number | null = null;
  let pickupLng: number | null = null;

  if (input.pickupType === 'home') {
    pickupLabel = pickupLabel || `Wohnort ${student.fullName}`;
    pickupAddress =
      pickupAddress ||
      formatAddress({
        street: student.homeStreet,
        postalCode: student.homePostalCode,
        city: student.homeCity,
      });
    pickupLat = student.homeLat;
    pickupLng = student.homeLng;
  } else if (input.pickupType === 'branch' && branch) {
    pickupLabel = pickupLabel || branch.name;
    pickupAddress =
      pickupAddress ||
      formatAddress({ street: branch.street, postalCode: branch.postalCode, city: branch.city });
    pickupLat = branch.lat;
    pickupLng = branch.lng;
  } else if (pickupAddress) {
    pickupLabel = pickupLabel || pickupAddress;
    const rules = targetInstructorId
      ? await loadInstructorWorkRules(targetInstructorId).catch(() => null)
      : null;
    const geo = await geocodeFreeformAddressServer(
      pickupAddress,
      rules?.routingSettings.geocodingMode ?? 'address',
    ).catch(() => null);
    pickupLat = geo?.lat ?? null;
    pickupLng = geo?.lng ?? null;
  }

  const ins = await getPool().query<RawSlotRequestRow>(
    `INSERT INTO slot_requests (
       school_id, student_id, instructor_id, requested_date,
       window_start, window_end, preferred_duration_min, category,
       pickup_type, pickup_label, pickup_address, pickup_lat, pickup_lng,
       student_note, status
     ) VALUES ($1,$2,$3,$4::date,$5::time,$6::time,$7,$8,$9,$10,$11,$12,$13,$14,'pending')
     RETURNING *`,
    [
      params.schoolId,
      params.studentId,
      targetInstructorId,
      input.requestedDate,
      input.windowStart,
      input.windowEnd,
      input.preferredDurationMin,
      input.category,
      input.pickupType,
      pickupLabel,
      pickupAddress,
      pickupLat,
      pickupLng,
      input.studentNote?.trim() || null,
    ],
  );
  const created = mapSlotRequestRow(ins.rows[0]);

  await recordSecurityAuditEvent({
    eventType: 'STUDENT_SLOT_REQUEST_CREATED',
    userId: params.studentId,
    ip: params.callerIp,
    details: {
      schoolId: params.schoolId,
      slotRequestId: created.id,
      requestedDate: created.requestedDate,
      windowStart: created.windowStart,
      windowEnd: created.windowEnd,
    },
  });

  await dispatchStaffSlotNotificationPush({
    schoolId: params.schoolId,
    instructorId: targetInstructorId,
    kind: 'created',
    slotRequestId: created.id,
    date: created.requestedDate,
    startTime: created.windowStart,
    endTime: created.windowEnd,
  });

  return created;
}

export async function withdrawStudentSlotRequest(params: {
  schoolId: string;
  studentId: string;
  requestId: string;
}): Promise<SlotRequestDto> {
  const upd = await getPool().query<RawSlotRequestRow>(
    `UPDATE slot_requests
        SET status = 'withdrawn',
            updated_at = NOW()
      WHERE id = $1 AND school_id = $2 AND student_id = $3 AND status = 'pending'
      RETURNING *`,
    [params.requestId, params.schoolId, params.studentId],
  );
  if (upd.rowCount === 0) {
    throw Object.assign(
      new Error('Offene Terminwunsch-Anfrage nicht gefunden oder bereits entschieden.'),
      { statusCode: 404 },
    );
  }
  return mapSlotRequestRow(upd.rows[0]);
}

function rideEndpointLocation(
  ride: PlannedRideDto,
  end: 'pickup' | 'dropoff',
  branches: BranchDto[],
  students: StudentDto[],
): LocationDescriptor {
  const type = end === 'pickup' ? ride.pickupType : ride.dropoffType;
  if (type === 'branch') {
    const br = ride.branchId ? branches.find((b) => b.id === ride.branchId) : branches[0];
    if (br) return branchToLocation(br);
  }
  if (type === 'home') {
    const stu = students.find((s) => s.id === ride.studentId);
    if (stu) return studentHomeToLocation(stu);
  }
  return {
    label: end === 'pickup' ? ride.pickupLabel : ride.dropoffLabel,
    addressText: end === 'pickup' ? ride.pickupAddress : ride.dropoffAddress,
    lat: end === 'pickup' ? ride.pickupLat : ride.dropoffLat,
    lng: end === 'pickup' ? ride.pickupLng : ride.dropoffLng,
  };
}

function evaluateSlotRequestFeasibility(params: {
  request: SlotRequestDto;
  student: StudentDto | undefined;
  targetInstructorId: string | null;
  vehicles: VehicleDto[];
  branches: BranchDto[];
  students: StudentDto[];
  workRules: WorkRulesDto;
  schoolLessons: PlannedRideDto[];
  fahrlgConfig: Awaited<ReturnType<typeof loadSchoolFahrlgConfig>>;
  trafficProfile: TrafficProfileDto | null;
  holidayPeriods: Awaited<ReturnType<typeof loadSchoolHolidayPeriods>>;
}): SlotRequestFeasibilityDto {
  const {
    request,
    student,
    targetInstructorId,
    vehicles,
    branches,
    students,
    workRules,
    schoolLessons,
    fahrlgConfig,
    trafficProfile,
    holidayPeriods,
  } = params;

  if (!student || !targetInstructorId) {
    return {
      canFit: false,
      proposedStartTime: null,
      proposedEndTime: null,
      vehicleId: null,
      vehicleCode: null,
      travelBeforeMin: null,
      travelAfterMin: null,
      trafficDelayMin: null,
      trafficLabel: null,
      conflictSummary: 'Kein aktiver Fahrschüler oder Stamm-Fahrlehrer zugeordnet.',
    };
  }

  const resolvedVeh = resolveRequiredVehicle({
    student,
    vehicles,
    rules: workRules,
    category: request.category,
    targetInstructorId,
  });
  const vehicleObj = resolvedVeh.vehicleId
    ? vehicles.find((v) => v.id === resolvedVeh.vehicleId) ?? null
    : null;

  const activeDayRides = schoolLessons.filter(
    (l) => l.date === request.requestedDate && isRideActiveStatus(l.status),
  );
  const instructorRides = activeDayRides
    .filter((l) => l.instructorId === targetInstructorId)
    .sort((a, b) => timeToMinutes(a.startTime) - timeToMinutes(b.startTime));

  const winStart = timeToMinutes(request.windowStart);
  const winEnd = timeToMinutes(request.windowEnd);
  const durMin = Math.max(45, request.preferredDurationMin);

  const reqPickupLoc: LocationDescriptor =
    request.pickupType === 'home'
      ? studentHomeToLocation(student)
      : request.pickupType === 'branch' && branches[0]
        ? branchToLocation(branches[0])
        : {
            label: request.pickupLabel || 'Abholort',
            addressText: request.pickupAddress || '',
            lat: request.pickupLat,
            lng: request.pickupLng,
          };

  const defaultBranch =
    (student.defaultBranchId ? branches.find((b) => b.id === student.defaultBranchId) : undefined) ??
    branches[0];
  const fallbackAnchor = defaultBranch ? branchToLocation(defaultBranch) : reqPickupLoc;

  let lastReason = 'Im gewünschten Zeitfenster ist kein passender Zeitslot frei.';
  let lastBeforeMin: number | null = null;
  let lastAfterMin: number | null = null;
  let lastTrafficDelay: number | null = null;
  let lastTrafficLabel: string | null = null;

  for (let candStart = winStart; candStart + durMin <= winEnd; candStart += 15) {
    const candEnd = candStart + durMin;
    const candStartStr = minutesToTime(candStart);
    const candEndStr = minutesToTime(candEnd);

    const overlapRide = activeDayRides.find((r) => {
      if (!rangesOverlap(candStart, candEnd, timeToMinutes(r.startTime), timeToMinutes(r.endTime))) {
        return false;
      }
      if (r.studentId === student.id) return true;
      if (r.instructorId === targetInstructorId) return true;
      if (
        resolvedVeh.vehicleId &&
        (r.vehicleId === resolvedVeh.vehicleId || r.secondaryVehicleId === resolvedVeh.vehicleId)
      ) {
        return true;
      }
      return false;
    });
    if (overlapRide) {
      lastReason =
        overlapRide.studentId === student.id
          ? `Schüler bereits verplant (${overlapRide.startTime}–${overlapRide.endTime})`
          : `Fahrlehrer oder Fahrzeug belegt (${overlapRide.startTime}–${overlapRide.endTime})`;
      continue;
    }

    let prevRide: PlannedRideDto | null = null;
    let nextRide: PlannedRideDto | null = null;
    for (const r of instructorRides) {
      if (timeToMinutes(r.endTime) <= candStart) prevRide = r;
      else if (timeToMinutes(r.startTime) >= candEnd && !nextRide) nextRide = r;
    }

    const fromBeforeLoc = prevRide
      ? rideEndpointLocation(prevRide, 'dropoff', branches, students)
      : fallbackAnchor;
    const toAfterLoc = nextRide
      ? rideEndpointLocation(nextRide, 'pickup', branches, students)
      : fallbackAnchor;

    const estBefore = estimateLocationTravelWithTraffic({
      from: fromBeforeLoc,
      to: reqPickupLoc,
      trafficProfile,
      holidayPeriods,
      departureDate: request.requestedDate,
      departureTime: prevRide ? prevRide.endTime : candStartStr,
      bookedDurationMin: durMin,
      includeHandoverBuffer: Boolean(prevRide),
    });
    const estAfter = estimateLocationTravelWithTraffic({
      from: reqPickupLoc,
      to: toAfterLoc,
      trafficProfile,
      holidayPeriods,
      departureDate: request.requestedDate,
      departureTime: candEndStr,
      bookedDurationMin: durMin,
      includeHandoverBuffer: Boolean(nextRide),
    });

    lastBeforeMin = estBefore.minutes;
    lastAfterMin = estAfter.minutes;
    lastTrafficDelay = (estBefore.trafficDelayMin ?? 0) + (estAfter.trafficDelayMin ?? 0);
    lastTrafficLabel = estBefore.appliedWindowLabel;

    if (prevRide && candStart - timeToMinutes(prevRide.endTime) < estBefore.minutes) {
      lastReason = `Anfahrt vom Vor-Termin dauert ca. ${estBefore.minutes} Min. (inkl. Puffer/Verkehr).`;
      continue;
    }
    if (nextRide && timeToMinutes(nextRide.startTime) - candEnd < estAfter.minutes) {
      lastReason = `Weiterfahrt zum Folgetermin dauert ca. ${estAfter.minutes} Min.`;
      continue;
    }

    const fahrlgStatus = evaluateInstructorDayFahrlg({
      instructorId: targetInstructorId,
      date: request.requestedDate,
      rides: [
        ...instructorRides,
        {
          id: `slot-req-${request.id}`,
          instructorId: targetInstructorId,
          date: request.requestedDate,
          startTime: candStartStr,
          endTime: candEndStr,
          durationMin: durMin,
          category: request.category,
          status: 'confirmed',
        },
      ],
      config: fahrlgConfig,
    });
    if (fahrlgStatus.limitExceeded && fahrlgConfig.fahrlgEnforcementMode === 'strict_block') {
      lastReason = `§ 28 FahrlG-Tageslimit wäre überschritten (${fahrlgStatus.practicalMinutes}/${fahrlgStatus.maxDailyPracticalMinutes} Min.).`;
      continue;
    }

    return {
      canFit: true,
      proposedStartTime: candStartStr,
      proposedEndTime: candEndStr,
      vehicleId: resolvedVeh.vehicleId,
      vehicleCode: vehicleObj?.code ?? null,
      travelBeforeMin: estBefore.minutes,
      travelAfterMin: estAfter.minutes,
      trafficDelayMin: lastTrafficDelay,
      trafficLabel: estBefore.appliedWindowLabel,
      conflictSummary: null,
    };
  }

  return {
    canFit: false,
    proposedStartTime: null,
    proposedEndTime: null,
    vehicleId: resolvedVeh.vehicleId,
    vehicleCode: vehicleObj?.code ?? null,
    travelBeforeMin: lastBeforeMin,
    travelAfterMin: lastAfterMin,
    trafficDelayMin: lastTrafficDelay,
    trafficLabel: lastTrafficLabel,
    conflictSummary: lastReason,
  };
}

export async function listSchoolSlotRequestsWithFeasibility(params: {
  schoolId: string;
  instructorId?: string | null;
  status?: SlotRequestStatus | 'all';
  db?: pg.Pool | pg.PoolClient;
}): Promise<SlotRequestDto[]> {
  const db = params.db ?? getPool();
  const statusFilter = params.status && params.status !== 'all' ? params.status : null;
  const res = await db.query<RawSlotRequestRow>(
    `SELECT sr.*,
            stu.full_name AS student_name,
            stu.license_class AS student_license_class,
            inst.full_name AS instructor_name
       FROM slot_requests sr
       LEFT JOIN users stu ON stu.id = sr.student_id
       LEFT JOIN users inst ON inst.id = sr.instructor_id
      WHERE sr.school_id = $1
        AND ($2::text IS NULL OR sr.status = $2)
        AND ($3::uuid IS NULL OR sr.instructor_id = $3 OR sr.instructor_id IS NULL)
      ORDER BY CASE WHEN sr.status = 'pending' THEN 0 ELSE 1 END,
               sr.requested_date ASC,
               sr.window_start ASC`,
    [params.schoolId, statusFilter, params.instructorId ?? null],
  );
  const requests = res.rows.map(mapSlotRequestRow);
  const pendingRequests = requests.filter((r) => r.status === 'pending');
  if (pendingRequests.length === 0) {
    return requests;
  }

  const [vehicles, branches, students, schoolLessons, fahrlgConfig] = await Promise.all([
    loadInstructorVehicles(params.schoolId, db),
    loadInstructorBranches(params.schoolId, db),
    loadInstructorStudents(params.schoolId, undefined, undefined, db),
    loadSchoolLessons(params.schoolId, undefined, db),
    loadSchoolFahrlgConfig(params.schoolId, db),
  ]);

  const studentById = new Map(students.map((s) => [s.id, s]));
  const rulesCache = new Map<string, WorkRulesDto>();
  const trafficCache = new Map<string, TrafficProfileDto | null>();
  const holidayCache = new Map<string, Awaited<ReturnType<typeof loadSchoolHolidayPeriods>>>();

  for (const req of requests) {
    if (req.status !== 'pending') continue;
    const stu = studentById.get(req.studentId);
    const targetInstId =
      req.instructorId ?? stu?.primaryInstructorId ?? stu?.instructorId ?? params.instructorId ?? null;
    if (!targetInstId) continue;

    let rules = rulesCache.get(targetInstId);
    if (!rules) {
      rules = await loadInstructorWorkRules(targetInstId, db);
      rulesCache.set(targetInstId, rules);
    }

    const branchKey = stu?.defaultBranchId ?? 'default';
    let traffic = trafficCache.get(branchKey);
    if (traffic === undefined) {
      traffic = await loadSchoolTrafficProfile(params.schoolId, {
        branchId: stu?.defaultBranchId ?? null,
        fallbackFederalState: rules.federalState,
        db: db as unknown as {
          query: (sql: string, params?: unknown[]) => Promise<{ rows: Record<string, unknown>[] }>;
        },
      }).catch(() => null);
      trafficCache.set(branchKey, traffic);
    }

    const yearKey = `${rules.federalState}:${req.requestedDate.slice(0, 4)}`;
    let holidays = holidayCache.get(yearKey);
    if (!holidays) {
      holidays = await loadSchoolHolidayPeriods(rules.federalState, [Number(req.requestedDate.slice(0, 4))], {
        db: db as unknown as {
          query: (sql: string, params?: unknown[]) => Promise<{ rows: Record<string, unknown>[] }>;
        },
      }).catch(() => []);
      holidayCache.set(yearKey, holidays);
    }

    req.feasibility = evaluateSlotRequestFeasibility({
      request: req,
      student: stu,
      targetInstructorId: targetInstId,
      vehicles,
      branches,
      students,
      workRules: rules,
      schoolLessons,
      fahrlgConfig,
      trafficProfile: traffic,
      holidayPeriods: holidays,
    });
  }

  return requests;
}

export async function approveSlotRequest(params: {
  schoolId: string;
  callerUserId: string;
  callerIp: string;
  requestId: string;
  restrictToInstructorId?: string | null;
  overrides?: {
    instructorId?: string;
    date?: string;
    startTime?: string;
    endTime?: string;
    vehicleId?: string | null;
    secondaryVehicleId?: string | null;
    category?: RideCategory;
    lessonTopic?: string | null;
    decisionNote?: string | null;
    confirmFahrlgOverride?: boolean;
  };
}): Promise<{ slotRequest: SlotRequestDto; rideId: string; warnings: string[] }> {
  const txRes = await withTransaction(async (client) => {
    const reqRes = await client.query<RawSlotRequestRow>(
      `SELECT * FROM slot_requests
        WHERE id = $1 AND school_id = $2
        FOR UPDATE`,
      [params.requestId, params.schoolId],
    );
    const rawReq = reqRes.rows[0];
    if (!rawReq) {
      throw Object.assign(new Error('Terminwunsch-Anfrage nicht gefunden.'), { statusCode: 404 });
    }
    if (
      params.restrictToInstructorId &&
      rawReq.instructor_id !== null &&
      rawReq.instructor_id !== params.restrictToInstructorId
    ) {
      throw Object.assign(
        new Error('Keine Berechtigung für die Terminwunsch-Anfrage eines anderen Fahrlehrers.'),
        { statusCode: 403 },
      );
    }
    if (rawReq.status !== 'pending') {
      throw new ScheduleConflictError(
        'INSTRUCTOR_CONFLICT',
        'Diese Terminwunsch-Anfrage wurde bereits bearbeitet.',
      );
    }

    const reqDto = mapSlotRequestRow(rawReq);
    const [vehicles, branches, students] = await Promise.all([
      loadInstructorVehicles(params.schoolId, client),
      loadInstructorBranches(params.schoolId, client),
      loadInstructorStudents(params.schoolId, undefined, undefined, client),
    ]);
    const student = students.find((s) => s.id === reqDto.studentId);
    if (!student || !isStudentTrainingActive(student)) {
      throw Object.assign(new Error('Fahrschüler gehört nicht zu dieser Fahrschule oder ist inaktiv.'), {
        statusCode: 400,
      });
    }

    const effInstructorId = params.restrictToInstructorId
      ? params.restrictToInstructorId
      : (params.overrides?.instructorId ??
        reqDto.instructorId ??
        student.primaryInstructorId ??
        student.instructorId);
    if (!effInstructorId) {
      throw Object.assign(new Error('Bitte einen zuständigen Fahrlehrer auswählen.'), {
        statusCode: 400,
      });
    }

    const workRules = await loadInstructorWorkRules(effInstructorId, client);
    const effDate = params.overrides?.date ?? reqDto.requestedDate;
    const effCategory = params.overrides?.category ?? reqDto.category;
    const startTime = params.overrides?.startTime ?? reqDto.windowStart;
    const endTime =
      params.overrides?.endTime ??
      minutesToTime(timeToMinutes(startTime) + reqDto.preferredDurationMin);
    const durationMin = timeToMinutes(endTime) - timeToMinutes(startTime);
    if (durationMin < 30 || durationMin > 240) {
      throw Object.assign(new Error('Endzeit muss mindestens 30 Min. nach Startzeit liegen.'), {
        statusCode: 400,
      });
    }

    const resolvedVeh = resolveRequiredVehicle({
      student,
      vehicles,
      rules: workRules,
      category: effCategory,
      targetInstructorId: effInstructorId,
      lessonOverrideVehicleId: params.overrides?.vehicleId ?? null,
      lessonOverrideSecondaryVehicleId: params.overrides?.secondaryVehicleId ?? null,
    });

    await checkRideConflictsTx(client, {
      schoolId: params.schoolId,
      candidates: [
        {
          instructorId: effInstructorId,
          studentId: student.id,
          vehicleId: resolvedVeh.vehicleId,
          secondaryVehicleId: resolvedVeh.secondaryVehicleId ?? null,
          date: effDate,
          startTime,
          endTime,
          status: 'confirmed',
        },
      ],
    });

    const fahrlgCheck = await checkFahrlgDailyLimitTx(client, {
      schoolId: params.schoolId,
      confirmFahrlgOverride: params.overrides?.confirmFahrlgOverride,
      candidates: [
        {
          instructorId: effInstructorId,
          date: effDate,
          startTime,
          endTime,
          durationMin,
          category: effCategory,
          status: 'confirmed',
        },
      ],
    });

    const branch =
      (student.defaultBranchId ? branches.find((b) => b.id === student.defaultBranchId) : undefined) ??
      branches[0];
    const pickupType = reqDto.pickupType || 'home';
    const homeAddr = formatAddress({
      street: student.homeStreet,
      postalCode: student.homePostalCode,
      city: student.homeCity,
    });
    const pickupLabel =
      reqDto.pickupLabel ||
      (pickupType === 'branch' && branch ? branch.name : `Wohnort ${student.fullName}`);
    const pickupAddr =
      reqDto.pickupAddress ||
      (pickupType === 'branch' && branch
        ? formatAddress({ street: branch.street, postalCode: branch.postalCode, city: branch.city })
        : homeAddr);
    const pickupLat =
      reqDto.pickupLat ?? (pickupType === 'branch' && branch ? branch.lat : student.homeLat);
    const pickupLng =
      reqDto.pickupLng ?? (pickupType === 'branch' && branch ? branch.lng : student.homeLng);

    const rideIns = await client.query<{ id: string }>(
      `INSERT INTO planned_rides (
         school_id, instructor_id, created_by_user_id, student_id, branch_id,
         vehicle_id, secondary_vehicle_id, transmission, category,
         lesson_date, start_time, end_time, duration_min,
         pickup_type, pickup_label, pickup_address, pickup_lat, pickup_lng,
         dropoff_type, dropoff_label, dropoff_address, dropoff_lat, dropoff_lng,
         estimated_deadhead_min, estimated_deadhead_km, status, ai_note, source,
         lesson_topic, is_published, published_at
       ) VALUES (
         $1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,0,0,'confirmed',$24,'manual',$25,TRUE,NOW()
       ) RETURNING id`,
      [
        params.schoolId,
        effInstructorId,
        params.callerUserId,
        student.id,
        branch?.id ?? null,
        resolvedVeh.vehicleId,
        resolvedVeh.secondaryVehicleId ?? null,
        resolvedVeh.transmission,
        effCategory,
        effDate,
        startTime,
        endTime,
        durationMin,
        pickupType,
        pickupLabel,
        pickupAddr,
        pickupLat,
        pickupLng,
        pickupType,
        pickupLabel,
        pickupAddr,
        pickupLat,
        pickupLng,
        reqDto.studentNote ? `Terminwunsch: ${reqDto.studentNote}` : 'Übernommener Terminwunsch',
        params.overrides?.lessonTopic?.trim() ||
          getDefaultLessonTopicForCategory(effCategory, student.licenseClass) ||
          null,
      ],
    );
    const rideId = rideIns.rows[0].id;

    const upd = await client.query<RawSlotRequestRow>(
      `UPDATE slot_requests
          SET status = 'approved',
              decided_by_user_id = $1,
              decided_at = NOW(),
              decision_note = $2,
              created_ride_id = $3,
              updated_at = NOW()
        WHERE id = $4 AND school_id = $5
        RETURNING *`,
      [
        params.callerUserId,
        params.overrides?.decisionNote?.trim() || null,
        rideId,
        params.requestId,
        params.schoolId,
      ],
    );

    return {
      slotRequest: mapSlotRequestRow(upd.rows[0]),
      rideId,
      warnings: fahrlgCheck.warnings,
    };
  });

  await syncRideReminderJob(txRes.rideId).catch(() => {});
  await enqueueRideCreatedNotice(txRes.rideId, { force: true }).catch(() => {});
  triggerNotificationWorkerSoon();
  await recordSecurityAuditEvent({
    eventType: 'SLOT_REQUEST_APPROVED',
    userId: params.callerUserId,
    ip: params.callerIp,
    details: {
      schoolId: params.schoolId,
      slotRequestId: params.requestId,
      rideId: txRes.rideId,
    },
  });

  return txRes;
}

export async function rejectSlotRequest(params: {
  schoolId: string;
  callerUserId: string;
  callerIp: string;
  requestId: string;
  restrictToInstructorId?: string | null;
  decisionNote?: string | null;
}): Promise<SlotRequestDto> {
  if (params.restrictToInstructorId) {
    const cur = await getPool().query<{ instructor_id: string | null }>(
      `SELECT instructor_id
         FROM slot_requests
        WHERE id = $1 AND school_id = $2
        LIMIT 1`,
      [params.requestId, params.schoolId],
    );
    const row = cur.rows[0];
    if (!row) {
      throw Object.assign(
        new Error('Offene Terminwunsch-Anfrage nicht gefunden oder bereits entschieden.'),
        { statusCode: 404 },
      );
    }
    if (row.instructor_id !== null && row.instructor_id !== params.restrictToInstructorId) {
      throw Object.assign(
        new Error('Keine Berechtigung für die Terminwunsch-Anfrage eines anderen Fahrlehrers.'),
        { statusCode: 403 },
      );
    }
  }
  const upd = await getPool().query<RawSlotRequestRow>(
    `UPDATE slot_requests
        SET status = 'rejected',
            decided_by_user_id = $1,
            decided_at = NOW(),
            decision_note = $2,
            updated_at = NOW()
      WHERE id = $3 AND school_id = $4 AND status = 'pending'
      RETURNING *`,
    [
      params.callerUserId,
      params.decisionNote?.trim() || null,
      params.requestId,
      params.schoolId,
    ],
  );
  if (upd.rowCount === 0) {
    throw Object.assign(
      new Error('Offene Terminwunsch-Anfrage nicht gefunden oder bereits entschieden.'),
      { statusCode: 404 },
    );
  }
  await recordSecurityAuditEvent({
    eventType: 'SLOT_REQUEST_REJECTED',
    userId: params.callerUserId,
    ip: params.callerIp,
    details: {
      schoolId: params.schoolId,
      slotRequestId: params.requestId,
      hasNote: Boolean(params.decisionNote?.trim()),
    },
  });
  return mapSlotRequestRow(upd.rows[0]);
}

export function formatSlotConflictSummary(dateIso: string, detail: string): string {
  return `${formatDateDe(dateIso)}: ${detail}`;
}
