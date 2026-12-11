import type pg from 'pg';
import { getPool, withTransaction } from '../db.js';
import type {
  AutoSlotSwapConfigDto,
  LessonStatus,
  LicenseClass,
  PlannedRideDto,
  RideCategory,
  SlotSwapOfferDto,
  SlotSwapOfferStatus,
  SlotSwapPublicStatusDto,
  TransmissionType,
} from '../types.js';
import { recordSecurityAuditEvent } from './audit.js';
import { ScheduleConflictError, checkRideConflictsTx, mapPgConflictError } from './conflicts.js';
import { generateOpaqueToken, signReminderUnsubscribeToken } from './crypto.js';
import {
  berlinLocalToUtcDate,
  formatWeekdayDateDe,
  normalizePgTime,
  rangesOverlap,
  timeToMinutes,
  todayBerlinIso,
} from './dateUtils.js';
import { formatAddress } from './distance.js';
import {
  FahrlgLimitError,
  checkFahrlgDailyLimitTx,
  loadSchoolFahrlgConfig,
} from './fahrlgCompliance.js';
import { computeGapFillerCandidates } from './gapFillers.js';
import { getDefaultLessonTopicForCategory } from './lessonTopics.js';
import {
  getFrontendOrigin,
  sendRideCreatedEmail,
  sendSlotSwapFeeWaivedStudentEmail,
  sendSlotSwapFilledStaffNoticeEmail,
} from './mailer.js';
import { syncRideReminderJob, triggerNotificationWorkerSoon } from './notifications.js';
import { normalizeRideCategory } from './rideCounters.js';
import { loadSchoolScheduleTimeBlocks } from './scheduleTimeBlocks.js';
import { loadSchoolSpecialLocations } from './studentLocations.js';
import {
  loadSchoolHolidayPeriods,
  loadSchoolTrafficProfile,
} from './trafficProfiles.js';
import {
  RIDE_CATEGORY_LABELS,
  isRideActiveStatus,
  isStudentTrainingActive,
} from './trainingRules.js';
import { loadSchoolVehicleAvailabilityRules } from './vehicleAvailability.js';
import { loadSchoolVehicleBlockedPeriods } from './vehicleBlockers.js';
import { resolveRequiredVehicle } from './vehicles.js';
import { dispatchPushToUserSubscriptions, getVapidConfig } from './webPush.js';
import {
  attachExamCountdownsToStudents,
  loadDrivingSchool,
  loadInstructorBlockedPeriods,
  loadInstructorBranches,
  loadInstructorFavoriteIds,
  loadInstructorProfile,
  loadInstructorStudents,
  loadInstructorVehicles,
  loadInstructorWorkRules,
  loadSchoolLessons,
} from './workspace.js';

export type QueryRunner = Pick<pg.Pool, 'query'>;

export const DEFAULT_AUTO_SLOT_SWAP_CONFIG: AutoSlotSwapConfigDto = {
  enabled: false,
  maxCandidates: 3,
  cutoffMinutes: 120,
  waiveFeeOnFill: true,
};

export async function loadAutoSlotSwapConfig(
  schoolId: string,
  db: QueryRunner = getPool(),
): Promise<AutoSlotSwapConfigDto> {
  try {
    const res = await db.query<{
      auto_slot_swap_enabled?: boolean | null;
      auto_slot_swap_max_candidates?: number | null;
      auto_slot_swap_cutoff_minutes?: number | null;
      auto_slot_swap_waive_fee_on_fill?: boolean | null;
    }>(
      `SELECT auto_slot_swap_enabled, auto_slot_swap_max_candidates,
              auto_slot_swap_cutoff_minutes, auto_slot_swap_waive_fee_on_fill
         FROM driving_schools
        WHERE id = $1
        LIMIT 1`,
      [schoolId],
    );
    const r = res.rows[0];
    if (!r) return { ...DEFAULT_AUTO_SLOT_SWAP_CONFIG };
    return {
      enabled: Boolean(r.auto_slot_swap_enabled),
      maxCandidates:
        r.auto_slot_swap_max_candidates != null
          ? Math.max(1, Math.min(10, Math.round(Number(r.auto_slot_swap_max_candidates))))
          : DEFAULT_AUTO_SLOT_SWAP_CONFIG.maxCandidates,
      cutoffMinutes:
        r.auto_slot_swap_cutoff_minutes != null
          ? Math.max(30, Math.round(Number(r.auto_slot_swap_cutoff_minutes)))
          : DEFAULT_AUTO_SLOT_SWAP_CONFIG.cutoffMinutes,
      waiveFeeOnFill:
        typeof r.auto_slot_swap_waive_fee_on_fill === 'boolean'
          ? r.auto_slot_swap_waive_fee_on_fill
          : DEFAULT_AUTO_SLOT_SWAP_CONFIG.waiveFeeOnFill,
    };
  } catch {
    return { ...DEFAULT_AUTO_SLOT_SWAP_CONFIG };
  }
}

export interface TriggerAutoSlotSwapResult {
  triggered: boolean;
  reason: string;
  offersCreated: number;
  offerIds: string[];
}

export async function triggerAutoSlotSwapForCancelledRide(params: {
  schoolId: string;
  cancelledRideId: string;
  cancelledByStudentId: string;
  now?: Date;
  db?: pg.Pool | pg.PoolClient;
}): Promise<TriggerAutoSlotSwapResult> {
  const db = params.db ?? getPool();
  const now = params.now ?? new Date();

  const config = await loadAutoSlotSwapConfig(params.schoolId, db);
  if (!config.enabled) {
    return { triggered: false, reason: 'disabled', offersCreated: 0, offerIds: [] };
  }

  const rideRes = await db.query<{
    id: string;
    school_id: string | null;
    instructor_id: string;
    student_id: string;
    branch_id: string | null;
    vehicle_id: string | null;
    secondary_vehicle_id: string | null;
    transmission: PlannedRideDto['transmission'];
    category: string | null;
    lesson_date: Date | string;
    start_time: string;
    end_time: string;
    duration_min: number;
    lesson_topic: string | null;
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
    status: LessonStatus;
    is_published?: boolean | null;
  }>(
    `SELECT id, school_id, instructor_id, student_id, branch_id,
            vehicle_id, secondary_vehicle_id, transmission, category,
            to_char(lesson_date, 'YYYY-MM-DD') AS lesson_date,
            start_time, end_time, duration_min, lesson_topic,
            pickup_type, pickup_label, pickup_address, pickup_lat, pickup_lng,
            dropoff_type, dropoff_label, dropoff_address, dropoff_lat, dropoff_lng,
            status, COALESCE(is_published, TRUE) AS is_published
       FROM planned_rides
      WHERE id = $1
        AND (school_id = $2 OR instructor_id = $2)
      LIMIT 1`,
    [params.cancelledRideId, params.schoolId],
  );
  const ride = rideRes.rows[0];
  if (!ride || ride.is_published === false) {
    return { triggered: false, reason: 'ride_not_found', offersCreated: 0, offerIds: [] };
  }

  const category = normalizeRideCategory(ride.category);
  if (category === 'practical_exam') {
    return { triggered: false, reason: 'exam_not_swappable', offersCreated: 0, offerIds: [] };
  }

  const lessonDateIso =
    ride.lesson_date instanceof Date
      ? ride.lesson_date.toISOString().slice(0, 10)
      : String(ride.lesson_date).slice(0, 10);
  const startTime = normalizePgTime(String(ride.start_time));
  const endTime = normalizePgTime(String(ride.end_time));

  const lessonStartUtc = berlinLocalToUtcDate(lessonDateIso, startTime);
  if (!lessonStartUtc) {
    return { triggered: false, reason: 'invalid_datetime', offersCreated: 0, offerIds: [] };
  }
  const minutesUntilStart = (lessonStartUtc.getTime() - now.getTime()) / 60_000;
  if (minutesUntilStart < config.cutoffMinutes) {
    return { triggered: false, reason: 'cutoff_reached', offersCreated: 0, offerIds: [] };
  }

  const filledRes = await db
    .query<{ id: string }>(
      `SELECT id
         FROM planned_rides
        WHERE filled_cancelled_ride_id = $1
          AND status NOT IN ('cancelled', 'cancelled_by_student', 'cancelled_by_school', 'cancelled_billable', 'cancelled_free', 'no_show')
        LIMIT 1`,
      [ride.id],
    )
    .catch(() => ({ rows: [] as Array<{ id: string }> }));
  if (filledRes.rows.length > 0) {
    return { triggered: false, reason: 'already_filled', offersCreated: 0, offerIds: [] };
  }

  const schoolId = ride.school_id ?? params.schoolId;
  const instructorId = ride.instructor_id;
  const todayIso = todayBerlinIso(now);

  const [
    school,
    instructorProfile,
    vehicles,
    branches,
    specialLocations,
    workRules,
    favoriteStudentIds,
    rawStudents,
    schoolLessons,
    vehicleBlockedPeriods,
    vehicleAvailabilityRules,
    scheduleTimeBlocks,
    blockedPeriods,
    fahrlgConfig,
  ] = await Promise.all([
    loadDrivingSchool(schoolId, db),
    loadInstructorProfile(instructorId, db),
    loadInstructorVehicles(schoolId, db),
    loadInstructorBranches(schoolId, db),
    loadSchoolSpecialLocations(schoolId, db).catch(() => []),
    loadInstructorWorkRules(instructorId, db),
    loadInstructorFavoriteIds(instructorId, db).catch(() => []),
    loadInstructorStudents(schoolId, undefined, undefined, db, {
      targetInstructorId: instructorId,
    }),
    loadSchoolLessons(schoolId, undefined, db),
    loadSchoolVehicleBlockedPeriods(schoolId, { fromIso: lessonDateIso, toIso: lessonDateIso, db }).catch(() => []),
    loadSchoolVehicleAvailabilityRules(schoolId, { db }).catch(() => []),
    loadSchoolScheduleTimeBlocks(schoolId, { fromDate: lessonDateIso, toDate: lessonDateIso, db }).catch(() => []),
    loadInstructorBlockedPeriods(instructorId, db).catch(() => []),
    loadSchoolFahrlgConfig(schoolId, db),
  ]);

  const [trafficProfile, schoolHolidays] = await Promise.all([
    loadSchoolTrafficProfile(schoolId, {
      branchId: ride.branch_id ?? null,
      fallbackFederalState: workRules.federalState,
      db: db as unknown as {
        query: (sql: string, params?: unknown[]) => Promise<{ rows: Record<string, unknown>[] }>;
      },
    }).catch(() => null),
    loadSchoolHolidayPeriods(workRules.federalState, [Number(lessonDateIso.slice(0, 4))], {
      db: db as unknown as {
        query: (sql: string, params?: unknown[]) => Promise<{ rows: Record<string, unknown>[] }>;
      },
    }).catch(() => []),
  ]);

  const hydratedStudents = attachExamCountdownsToStudents(
    rawStudents,
    schoolLessons,
    workRules,
    blockedPeriods,
    branches,
    todayIso,
  );
  const studentById = new Map(hydratedStudents.map((s) => [s.id, s]));

  const cancelledRideDto: PlannedRideDto = {
    id: ride.id,
    schoolId,
    instructorId,
    studentId: ride.student_id,
    branchId: ride.branch_id,
    vehicleId: ride.vehicle_id,
    secondaryVehicleId: ride.secondary_vehicle_id,
    transmission: ride.transmission,
    vehicleCode: '',
    vehicleLabel: '',
    secondaryVehicleCode: null,
    secondaryVehicleLabel: null,
    category,
    date: lessonDateIso,
    startTime,
    endTime,
    durationMin: ride.duration_min,
    pickupType: ride.pickup_type,
    pickupLabel: ride.pickup_label,
    pickupAddress: ride.pickup_address,
    pickupLat: ride.pickup_lat,
    pickupLng: ride.pickup_lng,
    dropoffType: ride.dropoff_type,
    dropoffLabel: ride.dropoff_label,
    dropoffAddress: ride.dropoff_address,
    dropoffLat: ride.dropoff_lat,
    dropoffLng: ride.dropoff_lng,
    estimatedDeadheadMin: 0,
    estimatedDeadheadKm: 0,
    status: ride.status,
    aiNote: null,
    source: 'manual',
    lessonTopic: ride.lesson_topic,
  };

  const gapResult = computeGapFillerCandidates({
    request: {
      date: lessonDateIso,
      startTime,
      endTime,
      cancelledRideId: ride.id,
      excludedStudentId: params.cancelledByStudentId,
      vehicleId: ride.vehicle_id,
      secondaryVehicleId: ride.secondary_vehicle_id,
      allowVehicleSwitch: false,
      maxDetourMinutes: 15,
      includeWithoutAvailability: true,
      includeOptedOut: false,
    },
    instructorId,
    instructorProfile,
    students: hydratedStudents,
    schoolLessons,
    vehicles,
    branches,
    specialLocations,
    workRules,
    favoriteStudentIds,
    cancelledRide: cancelledRideDto,
    vehicleBlockedPeriods,
    vehicleAvailabilityRules,
    scheduleTimeBlocks,
    fahrlgConfig,
    trafficProfile,
    schoolHolidays,
    todayIso,
  });

  if (gapResult.slot.slotAlreadyOccupied) {
    return { triggered: false, reason: 'slot_already_occupied', offersCreated: 0, offerIds: [] };
  }
  if (gapResult.timeBlockConflict) {
    return { triggered: false, reason: 'time_block_conflict', offersCreated: 0, offerIds: [] };
  }
  if (
    gapResult.fahrlgStatus?.exceedsDailyLimit &&
    gapResult.fahrlgStatus.enforcementMode === 'strict_block'
  ) {
    return { triggered: false, reason: 'fahrlg_limit_exceeded', offersCreated: 0, offerIds: [] };
  }

  const eligibleCandidates = gapResult.candidates
    .filter((c) => {
      const stu = studentById.get(c.studentId);
      if (!stu) return false;
      if (!isStudentTrainingActive(stu)) return false;
      if (stu.allowSpontaneousSlotOffers === false || stu.openForShortNotice === false) return false;
      return Boolean(c.email?.trim());
    })
    .slice(0, config.maxCandidates);

  if (eligibleCandidates.length === 0) {
    return { triggered: false, reason: 'no_matching_candidates', offersCreated: 0, offerIds: [] };
  }

  const rawExpiresMs = lessonStartUtc.getTime() - config.cutoffMinutes * 60_000;
  const expiresAt = new Date(
    Math.min(lessonStartUtc.getTime(), Math.max(now.getTime() + 5 * 60_000, rawExpiresMs)),
  );
  const dateLabel = formatWeekdayDateDe(lessonDateIso);
  const instructorName = instructorProfile.fullName || 'Dein Fahrlehrer';
  const schoolName = school?.name ?? null;
  const vapid = getVapidConfig();
  const offerIds: string[] = [];

  for (const cand of eligibleCandidates) {
    const recipientEmail = cand.email!.trim().toLowerCase();
    const offerToken = generateOpaqueToken(24);
    const vehicleLabel =
      cand.vehicleMatch.vehicleCode && cand.vehicleMatch.vehicleLabel
        ? `${cand.vehicleMatch.vehicleCode} – ${cand.vehicleMatch.vehicleLabel}`
        : cand.vehicleMatch.vehicleLabel || cand.vehicleMatch.vehicleCode || 'Ausbildungsfahrzeug';

    const insOffer = await db.query<{ id: string }>(
      `INSERT INTO slot_swap_offers (
         school_id, cancelled_ride_id, candidate_student_id, offer_token, status,
         expires_at, vehicle_id, secondary_vehicle_id, category, lesson_topic,
         pickup_type, pickup_label, pickup_address, pickup_lat, pickup_lng
       ) VALUES ($1,$2,$3,$4,'pending',$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)
       RETURNING id`,
      [
        schoolId,
        ride.id,
        cand.studentId,
        offerToken,
        expiresAt.toISOString(),
        cand.vehicleMatch.vehicleId ?? null,
        cand.vehicleMatch.secondaryVehicleId ?? null,
        cand.suggestedCategory,
        cand.suggestedTopic ?? null,
        cand.pickupType,
        cand.pickupLabel,
        cand.pickupAddress,
        cand.pickupLat ?? null,
        cand.pickupLng ?? null,
      ],
    );
    const offerId = String(insOffer.rows[0].id);
    offerIds.push(offerId);

    const payload = {
      offerId,
      cancelledRideId: ride.id,
      schoolId,
      studentName: cand.fullName,
      instructorName,
      schoolName,
      lessonDate: lessonDateIso,
      dateLabel,
      startTime,
      endTime,
      durationMin: ride.duration_min,
      category: cand.suggestedCategory,
      categoryLabel: RIDE_CATEGORY_LABELS[cand.suggestedCategory] ?? 'Fahrstunde',
      lessonTopic: cand.suggestedTopic ?? null,
      vehicleLabel,
      pickupAddress: cand.pickupAddress,
      offerToken,
    };

    await db.query(
      `INSERT INTO notification_jobs (
         job_type, idempotency_key, instructor_id, student_id, lesson_id,
         recipient_email, payload, scheduled_for, status, next_attempt_at
       )
       VALUES ('slot_swap_offer', $1, $2, $3, $4, $5, $6::jsonb, $7, 'pending', $7)
       ON CONFLICT (idempotency_key) DO NOTHING`,
      [
        `slot_swap_offer:${offerId}`,
        instructorId,
        cand.studentId,
        ride.id,
        recipientEmail,
        JSON.stringify(payload),
        now.toISOString(),
      ],
    );

    if (vapid.configured) {
      void dispatchPushToUserSubscriptions(
        {
          userId: cand.studentId,
          payload: {
            title: 'Freier Termin verfügbar',
            body: `${dateLabel}, ${startTime}–${endTime} Uhr bei ${instructorName} – jetzt übernehmen!`,
            icon: './icons/icon-192.png',
            badge: './icons/icon-192.png',
            tag: `irp-swap-${ride.id}`,
            data: {
              type: 'slot_swap_offer',
              ride_id: ride.id,
              date: lessonDateIso,
              open_gap_filler: false,
            },
          },
          db,
        },
      ).catch(() => {});
    }
  }

  if (offerIds.length > 0) {
    triggerNotificationWorkerSoon();
  }

  return {
    triggered: offerIds.length > 0,
    reason: offerIds.length > 0 ? 'ok' : 'no_offers_created',
    offersCreated: offerIds.length,
    offerIds,
  };
}

export async function getSlotSwapOfferStatusByToken(
  token: string,
  db: QueryRunner = getPool(),
): Promise<SlotSwapPublicStatusDto> {
  const clean = token.trim();
  if (!clean) {
    return {
      valid: false,
      alreadyTaken: false,
      expired: false,
      message: 'Dieser Tausch-Link ist ungültig.',
    };
  }

  const res = await db.query<{
    id: string;
    school_id: string;
    cancelled_ride_id: string;
    candidate_student_id: string;
    status: SlotSwapOfferStatus;
    expires_at: Date | string;
    pickup_address: string | null;
    lesson_date: Date | string;
    start_time: string;
    end_time: string;
    duration_min: number;
    instructor_id: string;
    instructor_name: string | null;
    school_name: string | null;
    student_full_name: string;
    student_is_active: boolean;
    student_training_status: string | null;
    vehicle_code: string | null;
    vehicle_label: string | null;
  }>(
    `SELECT sso.id, sso.school_id, sso.cancelled_ride_id, sso.candidate_student_id,
            sso.status, sso.expires_at, COALESCE(sso.pickup_address, pr.pickup_address) AS pickup_address,
            to_char(pr.lesson_date, 'YYYY-MM-DD') AS lesson_date,
            pr.start_time, pr.end_time, pr.duration_min, pr.instructor_id,
            inst.full_name AS instructor_name,
            ds.name AS school_name,
            stu.full_name AS student_full_name,
            stu.is_active AS student_is_active,
            COALESCE(stu.training_status, 'active') AS student_training_status,
            v.code AS vehicle_code, v.label AS vehicle_label
       FROM slot_swap_offers sso
       JOIN planned_rides pr ON pr.id = sso.cancelled_ride_id
       JOIN users stu ON stu.id = sso.candidate_student_id
       LEFT JOIN users inst ON inst.id = pr.instructor_id
       LEFT JOIN driving_schools ds ON ds.id = sso.school_id
       LEFT JOIN vehicles v ON v.id = COALESCE(sso.vehicle_id, pr.vehicle_id)
      WHERE sso.offer_token = $1
      LIMIT 1`,
    [clean],
  );

  const row = res.rows[0];
  if (!row) {
    return {
      valid: false,
      alreadyTaken: false,
      expired: false,
      message: 'Dieses Slot-Tausch-Angebot wurde nicht gefunden oder ist abgelaufen.',
    };
  }

  const lessonDate = String(row.lesson_date).slice(0, 10);
  const startTime = normalizePgTime(String(row.start_time));
  const endTime = normalizePgTime(String(row.end_time));
  const expiresIso = new Date(row.expires_at).toISOString();
  const isExpired = new Date(row.expires_at).getTime() <= Date.now() || row.status === 'expired';
  const studentFirstName = row.student_full_name.trim().split(/\s+/)[0] || row.student_full_name;
  const instructorName = row.instructor_name || 'Deine Fahrschule';
  const vehicleLabel =
    row.vehicle_code && row.vehicle_label
      ? `${row.vehicle_code} – ${row.vehicle_label}`
      : row.vehicle_label || row.vehicle_code || null;

  if (!row.student_is_active || row.student_training_status !== 'active') {
    return {
      valid: false,
      offerStatus: row.status,
      alreadyTaken: false,
      expired: true,
      message: 'Dein Fahrschüler-Konto ist aktuell nicht aktiv.',
    };
  }

  const [filledRes, dayRidesRes] = await Promise.all([
    db.query<{ id: string }>(
      `SELECT id
         FROM planned_rides
        WHERE filled_cancelled_ride_id = $1
          AND status NOT IN ('cancelled', 'cancelled_by_student', 'cancelled_by_school', 'cancelled_billable', 'cancelled_free', 'no_show')
        LIMIT 1`,
      [row.cancelled_ride_id],
    ),
    db.query<{ id: string; start_time: string; end_time: string; status: LessonStatus }>(
      `SELECT id, start_time, end_time, status
         FROM planned_rides
        WHERE instructor_id = $1
          AND lesson_date = $2::date
          AND status NOT IN ('cancelled', 'cancelled_by_student', 'cancelled_by_school', 'cancelled_billable', 'cancelled_free', 'no_show')`,
      [row.instructor_id, lessonDate],
    ),
  ]);

  const startMin = timeToMinutes(startTime);
  const endMin = timeToMinutes(endTime);
  const overlaps = dayRidesRes.rows.some(
    (r) =>
      isRideActiveStatus(r.status) &&
      rangesOverlap(startMin, endMin, timeToMinutes(normalizePgTime(r.start_time)), timeToMinutes(normalizePgTime(r.end_time))),
  );
  const alreadyTaken =
    row.status === 'accepted' || filledRes.rows.length > 0 || overlaps;

  return {
    valid: true,
    offerStatus: row.status,
    alreadyTaken,
    expired: !alreadyTaken && isExpired,
    date: lessonDate,
    startTime,
    endTime,
    durationMin: Number(row.duration_min),
    instructorName,
    schoolName: row.school_name ?? undefined,
    studentFirstName,
    pickupAddress: row.pickup_address,
    vehicleLabel,
    expiresAt: expiresIso,
    message:
      row.status === 'accepted'
        ? 'Dieser Termin wurde bereits verbindlich bestätigt.'
        : alreadyTaken
          ? 'Dieser Termin wurde leider bereits von einem anderen Fahrschüler übernommen.'
          : isExpired
            ? 'Die Annahmefrist für dieses Angebot ist abgelaufen.'
            : row.status === 'declined'
              ? 'Du hast dieses Angebot abgelehnt.'
              : `Dieser freie Termin bei ${instructorName} am ${formatWeekdayDateDe(lessonDate)} (${startTime}–${endTime} Uhr) ist noch verfügbar.`,
  };
}

export type AcceptSlotSwapOutcome =
  | {
      ok: true;
      lessonId: string;
      feeWaived: boolean;
      date: string;
      startTime: string;
      endTime: string;
      studentName: string;
      message: string;
    }
  | {
      ok: false;
      statusCode: 404 | 409;
      error: string;
      alreadyTaken: boolean;
      expired: boolean;
      message: string;
    };

export async function acceptSlotSwapOfferByToken(params: {
  token: string;
  ip?: string | null;
  now?: Date;
}): Promise<AcceptSlotSwapOutcome> {
  const clean = params.token.trim();
  const now = params.now ?? new Date();
  if (!clean) {
    return {
      ok: false,
      statusCode: 404,
      error: 'INVALID_SWAP_TOKEN',
      alreadyTaken: false,
      expired: false,
      message: 'Ungültiger Angebots-Token.',
    };
  }

  let txSuccess:
    | {
        lessonId: string;
        schoolId: string;
        instructorId: string;
        instructorName: string;
        instructorEmail: string | null;
        cancelledRideId: string;
        originalStudentId: string;
        originalStudentName: string;
        originalStudentEmail: string | null;
        candidateStudentId: string;
        candidateStudentName: string;
        candidateStudentEmail: string | null;
        lessonDate: string;
        startTime: string;
        endTime: string;
        durationMin: number;
        category: RideCategory;
        lessonTopic: string | null;
        vehicleLabel: string;
        pickupAddress: string;
        pickupLabel: string;
        feeWaived: boolean;
      }
    | undefined;

  try {
    txSuccess = await withTransaction(async (client) => {
      const offerRes = await client.query<{
        id: string;
        school_id: string;
        cancelled_ride_id: string;
        candidate_student_id: string;
        status: SlotSwapOfferStatus;
        expires_at: Date | string;
        vehicle_id: string | null;
        secondary_vehicle_id: string | null;
        category: string | null;
        lesson_topic: string | null;
        pickup_type: string | null;
        pickup_label: string | null;
        pickup_address: string | null;
        pickup_lat: number | null;
        pickup_lng: number | null;
      }>(
        `SELECT id, school_id, cancelled_ride_id, candidate_student_id, status, expires_at,
                vehicle_id, secondary_vehicle_id, category, lesson_topic,
                pickup_type, pickup_label, pickup_address, pickup_lat, pickup_lng
           FROM slot_swap_offers
          WHERE offer_token = $1
          FOR UPDATE`,
        [clean],
      );
      const offer = offerRes.rows[0];
      if (!offer) {
        throw Object.assign(new Error('Angebot nicht gefunden.'), {
          swapStatus: 404,
          swapCode: 'SWAP_OFFER_NOT_FOUND',
        });
      }

      const rideRes = await client.query<{
        id: string;
        school_id: string | null;
        instructor_id: string;
        student_id: string;
        branch_id: string | null;
        vehicle_id: string | null;
        secondary_vehicle_id: string | null;
        lesson_date: Date | string;
        start_time: string;
        end_time: string;
        duration_min: number;
        status: LessonStatus;
        ai_note: string | null;
        pickup_type: PlannedRideDto['pickupType'];
        pickup_label: string;
        pickup_address: string;
        pickup_lat: number | null;
        pickup_lng: number | null;
      }>(
        `SELECT id, school_id, instructor_id, student_id, branch_id,
                vehicle_id, secondary_vehicle_id,
                to_char(lesson_date, 'YYYY-MM-DD') AS lesson_date,
                start_time, end_time, duration_min, status, ai_note,
                pickup_type, pickup_label, pickup_address, pickup_lat, pickup_lng
           FROM planned_rides
          WHERE id = $1
          FOR UPDATE`,
        [offer.cancelled_ride_id],
      );
      const origRide = rideRes.rows[0];
      if (!origRide) {
        throw Object.assign(new Error('Ursprünglicher Termin wurde entfernt.'), {
          swapStatus: 404,
          swapCode: 'RIDE_NOT_FOUND',
        });
      }

      const filledRes = await client.query<{ id: string }>(
        `SELECT id
           FROM planned_rides
          WHERE filled_cancelled_ride_id = $1
            AND status NOT IN ('cancelled', 'cancelled_by_student', 'cancelled_by_school', 'cancelled_billable', 'cancelled_free', 'no_show')
          LIMIT 1`,
        [origRide.id],
      );
      if (filledRes.rows.length > 0 || offer.status === 'expired' || offer.status === 'accepted') {
        if (offer.status === 'pending') {
          await client.query(
            `UPDATE slot_swap_offers SET status = 'expired', responded_at = NOW() WHERE id = $1`,
            [offer.id],
          );
        }
        throw Object.assign(new Error('Dieser Termin wurde leider bereits vergeben.'), {
          swapStatus: 409,
          swapCode: 'SLOT_ALREADY_TAKEN',
          alreadyTaken: true,
        });
      }
      if (offer.status === 'declined') {
        throw Object.assign(new Error('Dieses Angebot wurde bereits abgelehnt.'), {
          swapStatus: 409,
          swapCode: 'OFFER_DECLINED',
        });
      }

      if (new Date(offer.expires_at).getTime() <= now.getTime()) {
        await client.query(
          `UPDATE slot_swap_offers SET status = 'expired', responded_at = NOW() WHERE id = $1`,
          [offer.id],
        );
        throw Object.assign(new Error('Die Annahmefrist für dieses Angebot ist abgelaufen.'), {
          swapStatus: 409,
          swapCode: 'OFFER_EXPIRED',
          expired: true,
        });
      }

      const [candRes, origStuRes, instRes] = await Promise.all([
        client.query<{
          id: string;
          email: string | null;
          full_name: string;
          license_class: LicenseClass;
          completed_lessons_count: number;
          completed_regular_units: number | null;
          b197_switch_at_lesson: number | null;
          vehicle_override_id: string | null;
          secondary_vehicle_override_id: string | null;
          transmission_override: TransmissionType | null;
          home_street: string | null;
          home_postal_code: string | null;
          home_city: string | null;
          home_lat: number | null;
          home_lng: number | null;
          default_branch_id: string | null;
          is_active: boolean;
          student_status: string;
          training_status?: string | null;
        }>(
          `SELECT id, email, full_name, license_class, completed_lessons_count,
                  completed_regular_units, b197_switch_at_lesson,
                  vehicle_override_id, secondary_vehicle_override_id, transmission_override,
                  home_street, home_postal_code, home_city, home_lat, home_lng,
                  default_branch_id, is_active, student_status,
                  COALESCE(training_status, 'active') AS training_status
             FROM users
            WHERE id = $1 AND role = 'student'
            LIMIT 1`,
          [offer.candidate_student_id],
        ),
        client.query<{ id: string; full_name: string; email: string | null }>(
          'SELECT id, full_name, email FROM users WHERE id = $1 LIMIT 1',
          [origRide.student_id],
        ),
        client.query<{ id: string; full_name: string; email: string | null }>(
          'SELECT id, full_name, email FROM users WHERE id = $1 LIMIT 1',
          [origRide.instructor_id],
        ),
      ]);

      const cand = candRes.rows[0];
      if (!cand || !cand.is_active || cand.student_status !== 'active' || cand.training_status !== 'active') {
        throw Object.assign(new Error('Fahrschüler-Konto nicht aktiv.'), {
          swapStatus: 404,
          swapCode: 'STUDENT_INACTIVE',
        });
      }

      const schoolId = origRide.school_id ?? offer.school_id;
      const lessonDate = String(origRide.lesson_date).slice(0, 10);
      const startTime = normalizePgTime(String(origRide.start_time));
      const endTime = normalizePgTime(String(origRide.end_time));
      const category = normalizeRideCategory(offer.category ?? 'regular');

      const [config, vehicles, branches, workRules] = await Promise.all([
        loadAutoSlotSwapConfig(schoolId, client),
        loadInstructorVehicles(schoolId, client),
        loadInstructorBranches(schoolId, client),
        loadInstructorWorkRules(origRide.instructor_id, client),
      ]);

      const resolvedVeh = resolveRequiredVehicle({
        student: {
          licenseClass: cand.license_class,
          completedLessonsCount: cand.completed_lessons_count,
          completedRegularUnits: cand.completed_regular_units ?? cand.completed_lessons_count,
          b197SwitchAtLesson: cand.b197_switch_at_lesson,
          vehicleOverrideId: cand.vehicle_override_id,
          secondaryVehicleOverrideId: cand.secondary_vehicle_override_id,
          transmissionOverride: cand.transmission_override,
        },
        vehicles,
        rules: workRules,
        targetInstructorId: origRide.instructor_id,
        lessonOverrideVehicleId: offer.vehicle_id ?? origRide.vehicle_id,
        lessonOverrideSecondaryVehicleId:
          offer.secondary_vehicle_id ?? origRide.secondary_vehicle_id,
        category,
      });

      await checkRideConflictsTx(client, {
        schoolId,
        candidates: [
          {
            instructorId: origRide.instructor_id,
            studentId: cand.id,
            vehicleId: resolvedVeh.vehicleId,
            secondaryVehicleId: resolvedVeh.secondaryVehicleId ?? null,
            date: lessonDate,
            startTime,
            endTime,
            status: 'confirmed',
          },
        ],
      });

      await checkFahrlgDailyLimitTx(client, {
        schoolId,
        candidates: [
          {
            instructorId: origRide.instructor_id,
            date: lessonDate,
            startTime,
            endTime,
            durationMin: Number(origRide.duration_min),
            category,
            status: 'confirmed',
          },
        ],
        confirmFahrlgOverride: false,
      });

      const homeAddr = formatAddress({
        street: cand.home_street ?? '',
        postalCode: cand.home_postal_code ?? '',
        city: cand.home_city ?? '',
      });
      const pickupAddress = offer.pickup_address?.trim() || homeAddr || origRide.pickup_address;
      const pickupLabel = offer.pickup_label?.trim() || `Wohnort ${cand.full_name}`;
      const pickupType = offer.pickup_type === 'custom' ? 'custom' : 'home';
      const pickupLat = offer.pickup_lat ?? cand.home_lat ?? null;
      const pickupLng = offer.pickup_lng ?? cand.home_lng ?? null;
      const branch =
        (cand.default_branch_id
          ? branches.find((b) => b.id === cand.default_branch_id && b.isActive)
          : undefined) ??
        branches.find((b) => b.isDefaultStart && b.isActive) ??
        null;
      const effectiveTopic =
        offer.lesson_topic?.trim() || getDefaultLessonTopicForCategory(category, cand.license_class);

      const ins = await client.query<{ id: string }>(
        `INSERT INTO planned_rides (
           school_id, instructor_id, created_by_user_id, student_id, branch_id,
           vehicle_id, secondary_vehicle_id, transmission, category,
           lesson_date, start_time, end_time, duration_min,
           pickup_type, pickup_label, pickup_address, pickup_lat, pickup_lng,
           dropoff_type, dropoff_label, dropoff_address, dropoff_lat, dropoff_lng,
           estimated_deadhead_min, estimated_deadhead_km, status, ai_note, source,
           lesson_topic, internal_notes, filled_cancelled_ride_id,
           is_published, published_at
         ) VALUES (
           $1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25,$26,$27,$28,$29,$30,$31,TRUE,NOW()
         ) RETURNING id`,
        [
          schoolId,
          origRide.instructor_id,
          cand.id,
          cand.id,
          branch?.id ?? origRide.branch_id ?? null,
          resolvedVeh.vehicleId,
          resolvedVeh.secondaryVehicleId ?? null,
          resolvedVeh.transmission,
          category,
          lessonDate,
          startTime,
          endTime,
          Number(origRide.duration_min),
          pickupType,
          pickupLabel,
          pickupAddress,
          pickupLat,
          pickupLng,
          pickupType,
          pickupLabel,
          pickupAddress,
          pickupLat,
          pickupLng,
          0,
          0,
          'confirmed',
          'Spontan über automatischen Schüler-Slot-Tausch übernommen',
          'manual',
          effectiveTopic,
          null,
          origRide.id,
        ],
      );
      const newLessonId = String(ins.rows[0].id);

      await client.query(
        `UPDATE slot_swap_offers
            SET status = 'accepted',
                responded_at = $2::timestamptz
          WHERE id = $1`,
        [offer.id, now.toISOString()],
      );

      await client.query(
        `UPDATE slot_swap_offers
            SET status = 'expired',
                responded_at = COALESCE(responded_at, $3::timestamptz)
          WHERE cancelled_ride_id = $1
            AND id <> $2
            AND status = 'pending'`,
        [origRide.id, offer.id, now.toISOString()],
      );

      await client.query(
        `UPDATE notification_jobs
            SET status = 'cancelled',
                last_error = 'Slot bereits durch ersten Nachrücker übernommen',
                updated_at = NOW()
          WHERE lesson_id = $1
            AND job_type = 'slot_swap_offer'
            AND status = 'pending'`,
        [origRide.id],
      ).catch(() => {});

      let feeWaived = false;
      if (
        config.waiveFeeOnFill &&
        (origRide.status === 'cancelled_billable' || origRide.status === 'cancelled_by_student')
      ) {
        const prevNote = (origRide.ai_note ?? '').trim();
        const feeNote = `Slot automatisch durch ${cand.full_name} übernommen (gebührenfrei)`;
        const nextNote = prevNote ? `${feeNote} · ${prevNote}`.slice(0, 600) : feeNote;
        await client.query(
          `UPDATE planned_rides
              SET status = 'cancelled_free',
                  billing_sync_status = 'pending',
                  billing_synced_at = NULL,
                  billing_synced_by_user_id = NULL,
                  ai_note = $2,
                  updated_at = NOW()
            WHERE id = $1`,
          [origRide.id, nextNote],
        );
        feeWaived = true;
      }

      return {
        lessonId: newLessonId,
        schoolId,
        instructorId: origRide.instructor_id,
        instructorName: instRes.rows[0]?.full_name || 'Fahrlehrer',
        instructorEmail: instRes.rows[0]?.email ?? null,
        cancelledRideId: origRide.id,
        originalStudentId: origRide.student_id,
        originalStudentName: origStuRes.rows[0]?.full_name || 'Fahrschüler',
        originalStudentEmail: origStuRes.rows[0]?.email ?? null,
        candidateStudentId: cand.id,
        candidateStudentName: cand.full_name,
        candidateStudentEmail: cand.email ?? null,
        lessonDate,
        startTime,
        endTime,
        durationMin: Number(origRide.duration_min),
        category,
        lessonTopic: effectiveTopic,
        vehicleLabel: resolvedVeh.vehicleLabel || resolvedVeh.vehicleCode || 'Ausbildungsfahrzeug',
        pickupAddress,
        pickupLabel,
        feeWaived,
      };
    });
  } catch (err) {
    const customErr = err as {
      swapStatus?: 404 | 409;
      swapCode?: string;
      alreadyTaken?: boolean;
      expired?: boolean;
      message?: string;
    };
    if (customErr.swapStatus) {
      return {
        ok: false,
        statusCode: customErr.swapStatus,
        error: customErr.swapCode || 'SWAP_FAILED',
        alreadyTaken: Boolean(customErr.alreadyTaken),
        expired: Boolean(customErr.expired),
        message: customErr.message || 'Slot konnte nicht übernommen werden.',
      };
    }
    if (err instanceof FahrlgLimitError) {
      return {
        ok: false,
        statusCode: 409,
        error: 'FAHRLG_DAILY_LIMIT_EXCEEDED',
        alreadyTaken: false,
        expired: false,
        message:
          'Dieser Slot kann nicht mehr gebucht werden, da das § 28 FahrlG-Tageslimit (495 Min.) erreicht ist.',
      };
    }
    if (err instanceof ScheduleConflictError || mapPgConflictError(err)) {
      return {
        ok: false,
        statusCode: 409,
        error: 'SLOT_ALREADY_TAKEN',
        alreadyTaken: true,
        expired: false,
        message: 'Dieser Termin wurde leider bereits vergeben.',
      };
    }
    throw err;
  }

  const res = txSuccess!;
  const dateLabel = formatWeekdayDateDe(res.lessonDate);

  await syncRideReminderJob(res.lessonId).catch(() => {});

  if (res.candidateStudentEmail) {
    await sendRideCreatedEmail({
      to: res.candidateStudentEmail,
      studentId: res.candidateStudentId,
      studentName: res.candidateStudentName,
      instructorName: res.instructorName,
      lessonId: res.lessonId,
      lessonDate: res.lessonDate,
      dateLabel,
      startTime: res.startTime,
      endTime: res.endTime,
      durationMin: res.durationMin,
      categoryLabel: RIDE_CATEGORY_LABELS[res.category] ?? 'Fahrstunde',
      lessonTopic: res.lessonTopic,
      vehicleLabel: res.vehicleLabel,
      pickupLabel: res.pickupLabel,
      pickupAddress: res.pickupAddress,
      dropoffLabel: res.pickupLabel,
      dropoffAddress: res.pickupAddress,
      unsubscribeToken: signReminderUnsubscribeToken(res.candidateStudentId),
    }).catch(() => {});
  }

  if (res.feeWaived && res.originalStudentEmail) {
    await sendSlotSwapFeeWaivedStudentEmail({
      to: res.originalStudentEmail,
      studentName: res.originalStudentName,
      dateLabel,
      startTime: res.startTime,
      endTime: res.endTime,
    }).catch(() => {});
  }

  try {
    const staffRecipients = await getPool().query<{
      id: string;
      full_name: string;
      email: string | null;
    }>(
      `SELECT id, full_name, email
         FROM users
        WHERE school_id = $1
          AND is_active = TRUE
          AND email IS NOT NULL
          AND (id = $2 OR role IN ('dispatcher', 'school_admin'))`,
      [res.schoolId, res.instructorId],
    );
    const seenEmails = new Set<string>();
    const recipients = staffRecipients.rows.length > 0
      ? staffRecipients.rows
      : res.instructorEmail
        ? [{ id: res.instructorId, full_name: res.instructorName, email: res.instructorEmail }]
        : [];
    for (const r of recipients) {
      const em = (r.email ?? '').trim().toLowerCase();
      if (!em || seenEmails.has(em)) continue;
      seenEmails.add(em);
      await sendSlotSwapFilledStaffNoticeEmail({
        to: em,
        recipientName: r.full_name || 'Team',
        studentName: res.candidateStudentName,
        instructorName: res.instructorName,
        lessonDate: res.lessonDate,
        dateLabel,
        startTime: res.startTime,
        endTime: res.endTime,
        vehicleLabel: res.vehicleLabel,
        pickupAddress: res.pickupAddress,
        feeWaived: res.feeWaived,
      }).catch(() => {});
    }
  } catch {
    if (res.instructorEmail) {
      await sendSlotSwapFilledStaffNoticeEmail({
        to: res.instructorEmail,
        recipientName: res.instructorName,
        studentName: res.candidateStudentName,
        instructorName: res.instructorName,
        lessonDate: res.lessonDate,
        dateLabel,
        startTime: res.startTime,
        endTime: res.endTime,
        vehicleLabel: res.vehicleLabel,
        pickupAddress: res.pickupAddress,
        feeWaived: res.feeWaived,
      }).catch(() => {});
    }
  }

  await recordSecurityAuditEvent({
    eventType: 'SLOT_SWAP_OFFER_ACCEPTED',
    userId: res.candidateStudentId,
    email: res.candidateStudentEmail ?? undefined,
    ip: params.ip,
    details: {
      schoolId: res.schoolId,
      cancelledRideId: res.cancelledRideId,
      newLessonId: res.lessonId,
      feeWaived: res.feeWaived,
    },
  });

  return {
    ok: true,
    lessonId: res.lessonId,
    feeWaived: res.feeWaived,
    date: res.lessonDate,
    startTime: res.startTime,
    endTime: res.endTime,
    studentName: res.candidateStudentName,
    message: `Bestätigt! Der Termin am ${dateLabel} (${res.startTime}–${res.endTime} Uhr) gehört jetzt dir.`,
  };
}

export async function declineSlotSwapOfferByToken(params: {
  token: string;
  ip?: string | null;
  db?: QueryRunner;
}): Promise<{ ok: boolean; message: string }> {
  const db = params.db ?? getPool();
  const clean = params.token.trim();
  if (!clean) {
    return { ok: false, message: 'Ungültiger Angebots-Token.' };
  }

  const res = await db.query<{
    id: string;
    school_id: string;
    cancelled_ride_id: string;
    candidate_student_id: string;
  }>(
    `UPDATE slot_swap_offers
        SET status = 'declined',
            responded_at = NOW()
      WHERE offer_token = $1
        AND status = 'pending'
      RETURNING id, school_id, cancelled_ride_id, candidate_student_id`,
    [clean],
  );
  if (res.rowCount === 0) {
    return {
      ok: false,
      message: 'Dieses Angebot wurde bereits bearbeitet oder ist abgelaufen.',
    };
  }

  await recordSecurityAuditEvent({
    eventType: 'SLOT_SWAP_OFFER_DECLINED',
    userId: res.rows[0].candidate_student_id,
    ip: params.ip,
    details: {
      schoolId: res.rows[0].school_id,
      cancelledRideId: res.rows[0].cancelled_ride_id,
    },
  });

  return { ok: true, message: 'Du hast das Termin-Angebot abgelehnt.' };
}

export async function listStudentPendingSwapOffers(
  studentId: string,
  db: QueryRunner = getPool(),
): Promise<SlotSwapOfferDto[]> {
  try {
    const res = await db.query<{
      id: string;
      school_id: string;
      cancelled_ride_id: string;
      candidate_student_id: string;
      offer_token: string;
      status: SlotSwapOfferStatus;
      expires_at: Date | string;
      responded_at: Date | string | null;
      pickup_address: string | null;
      created_at: Date | string;
      lesson_date: Date | string;
      start_time: string;
      end_time: string;
      duration_min: number;
      instructor_name: string | null;
      vehicle_code: string | null;
      vehicle_label: string | null;
    }>(
      `SELECT sso.id, sso.school_id, sso.cancelled_ride_id, sso.candidate_student_id,
              sso.offer_token, sso.status, sso.expires_at, sso.responded_at,
              COALESCE(sso.pickup_address, pr.pickup_address) AS pickup_address,
              sso.created_at,
              to_char(pr.lesson_date, 'YYYY-MM-DD') AS lesson_date,
              pr.start_time, pr.end_time, pr.duration_min,
              inst.full_name AS instructor_name,
              v.code AS vehicle_code, v.label AS vehicle_label
         FROM slot_swap_offers sso
         JOIN planned_rides pr ON pr.id = sso.cancelled_ride_id
         LEFT JOIN users inst ON inst.id = pr.instructor_id
         LEFT JOIN vehicles v ON v.id = COALESCE(sso.vehicle_id, pr.vehicle_id)
        WHERE sso.candidate_student_id = $1
          AND sso.status = 'pending'
          AND sso.expires_at > NOW()
        ORDER BY pr.lesson_date ASC, pr.start_time ASC`,
      [studentId],
    );

    return res.rows.map((r) => ({
      id: r.id,
      schoolId: r.school_id,
      cancelledRideId: r.cancelled_ride_id,
      candidateStudentId: r.candidate_student_id,
      offerToken: r.offer_token,
      status: r.status,
      expiresAt: new Date(r.expires_at).toISOString(),
      respondedAt: r.responded_at ? new Date(r.responded_at).toISOString() : null,
      date: String(r.lesson_date).slice(0, 10),
      startTime: normalizePgTime(String(r.start_time)),
      endTime: normalizePgTime(String(r.end_time)),
      durationMin: Number(r.duration_min),
      instructorName: r.instructor_name ?? null,
      pickupAddress: r.pickup_address ?? null,
      vehicleLabel:
        r.vehicle_code && r.vehicle_label
          ? `${r.vehicle_code} – ${r.vehicle_label}`
          : r.vehicle_label || r.vehicle_code || null,
      createdAt: new Date(r.created_at).toISOString(),
    }));
  } catch {
    return [];
  }
}

export async function listSchoolSlotSwapOffers(
  schoolId: string,
  cancelledRideId?: string | null,
  db: QueryRunner = getPool(),
): Promise<SlotSwapOfferDto[]> {
  try {
    const res = await db.query<{
      id: string;
      school_id: string;
      cancelled_ride_id: string;
      candidate_student_id: string;
      candidate_student_name: string | null;
      status: SlotSwapOfferStatus;
      expires_at: Date | string;
      responded_at: Date | string | null;
      pickup_address: string | null;
      created_at: Date | string;
      lesson_date: Date | string;
      start_time: string;
      end_time: string;
      duration_min: number;
      instructor_name: string | null;
    }>(
      `SELECT sso.id, sso.school_id, sso.cancelled_ride_id, sso.candidate_student_id,
              stu.full_name AS candidate_student_name,
              sso.status, sso.expires_at, sso.responded_at,
              COALESCE(sso.pickup_address, pr.pickup_address) AS pickup_address,
              sso.created_at,
              to_char(pr.lesson_date, 'YYYY-MM-DD') AS lesson_date,
              pr.start_time, pr.end_time, pr.duration_min,
              inst.full_name AS instructor_name
         FROM slot_swap_offers sso
         JOIN planned_rides pr ON pr.id = sso.cancelled_ride_id
         LEFT JOIN users stu ON stu.id = sso.candidate_student_id
         LEFT JOIN users inst ON inst.id = pr.instructor_id
        WHERE sso.school_id = $1
          AND ($2::uuid IS NULL OR sso.cancelled_ride_id = $2::uuid)
        ORDER BY sso.created_at DESC
        LIMIT 50`,
      [schoolId, cancelledRideId ?? null],
    );

    return res.rows.map((r) => ({
      id: r.id,
      schoolId: r.school_id,
      cancelledRideId: r.cancelled_ride_id,
      candidateStudentId: r.candidate_student_id,
      candidateStudentName: r.candidate_student_name ?? undefined,
      status: r.status,
      expiresAt: new Date(r.expires_at).toISOString(),
      respondedAt: r.responded_at ? new Date(r.responded_at).toISOString() : null,
      date: String(r.lesson_date).slice(0, 10),
      startTime: normalizePgTime(String(r.start_time)),
      endTime: normalizePgTime(String(r.end_time)),
      durationMin: Number(r.duration_min),
      instructorName: r.instructor_name ?? null,
      pickupAddress: r.pickup_address ?? null,
      createdAt: new Date(r.created_at).toISOString(),
    }));
  } catch {
    return [];
  }
}

export function buildSlotSwapOfferUrl(token: string): string {
  return `${getFrontendOrigin()}/#/slot-swap-offer?token=${encodeURIComponent(token)}`;
}
