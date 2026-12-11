import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { getPool, withTransaction } from '../db.js';
import { requireRole } from '../middleware/auth.js';
import { recordSecurityAuditEvent } from '../services/audit.js';
import { loadAutoSlotSwapConfig, triggerAutoSlotSwapForCancelledRide } from '../services/slotSwap.js';
import {
  DEFAULT_COMPETENCY_AREAS,
  loadSchoolCompetencyAreas,
  loadStudentCompetencyChecks,
} from '../services/competencies.js';
import { hashIpForConsent, verifyPassword } from '../services/crypto.js';
import {
  evaluateCancellationPolicy,
  loadSchoolCancellationPolicy,
} from '../services/cancellationPolicies.js';
import {
  loadUserPreferredLanguage,
  SUPPORTED_LANGUAGES,
} from '../services/i18n.js';
import { loadStudentMessagingPreferences } from '../services/notificationDispatcher.js';
import {
  computeAndStoreStandbyRadarForCancelledRide,
  type StandbyRadarTriggerResult,
} from '../services/standbyRadar.js';
import {
  computeStudentB197Progress,
  DEFAULT_B197_REQUIRED_MINUTES,
} from '../services/b197Progress.js';
import { resolveAvailabilityPriority } from '../services/availabilityWindows.js';
import { normalizePgTime } from '../services/dateUtils.js';
import { parseSingleLineAddress } from '../services/distance.js';
import { resolveSpecialRideChainConfig } from '../services/specialRideChains.js';
import {
  computeStudentExamCountdown,
  extractBerlinDateAndTime,
} from '../services/examCountdown.js';
import { loadIntensivePeriodsForStudent } from '../services/intensivePeriods.js';
import { getUserConsentsAndStatus } from '../services/legal.js';
import {
  cancelPendingRemindersForStudent,
  cancelRideReminderJobs,
  enqueueStudentCancellationAlert,
  enqueueStudentCancellationPush,
  resyncUpcomingRemindersForStudent,
  syncRideReminderJob,
  triggerNotificationWorkerSoon,
} from '../services/notifications.js';
import { MAX_PASSWORD_LENGTH } from '../services/passwordPolicy.js';
import { extractClientIp } from '../services/rateLimit.js';
import { geocodeAddressServer } from '../services/routing.js';
import {
  getBerlinTodayIso,
  resolveStudentStatusChange,
  STUDENT_ACTION_STATUSES,
} from '../services/lessonStatus.js';
import {
  deriveDeviceLabelFromUserAgent,
  getVapidConfig,
  isValidPushEndpointUrl,
  listUserPushSubscriptions,
  mapPushSubscriptionRow,
  type StoredPushSubscriptionRow,
} from '../services/webPush.js';
import { getRequiredSpecialUnits } from '../services/trainingRules.js';
import {
  GEOCODING_FAILED_WARNING,
  loadSchoolSpecialLocations,
  loadStudentSavedLocations,
  normalizeIncomingAvailabilitySlot,
  resolveAvailabilityAdhocCoords,
  syncStudentDefaultHomeLocation,
} from '../services/studentLocations.js';
import { resolveRequiredVehicle } from '../services/vehicles.js';
import {
  loadInstructorBlockedPeriods,
  loadInstructorBranches,
  loadInstructorVehicles,
  loadInstructorWorkRules,
  loadSchoolLessons,
  loadStudentLessonsForPortal,
} from '../services/workspace.js';
import type {
  AvailabilityDropoffLocationType,
  AvailabilityPickupLocationType,
  AvailabilitySlotDto,
  LessonStatus,
  LicenseClass,
  PracticalExamStatus,
  SupportedLanguage,
  TransmissionType,
} from '../types.js';

const pickupLocationTypeEnum = z.enum([
  'student_location',
  'branch',
  'special_location',
  'custom_adhoc',
]);

const dropoffLocationTypeEnum = z.enum([
  'same_as_pickup',
  'student_location',
  'branch',
  'special_location',
  'custom_adhoc',
  'flexible',
]);

const studentAvailabilityUpdateSchema = z.object({
  availabilities: z
    .array(
      z.object({
        dayOfWeek: z.number().int().min(1).max(7).nullable().optional(),
        specificDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
        startTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
        endTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
        pickupOverrideAddress: z.string().max(250).nullable().optional(),
        pickupLocationType: pickupLocationTypeEnum.optional(),
        pickupLocationId: z.string().uuid().nullable().optional(),
        pickupAdhocAddress: z.string().max(250).nullable().optional(),
        dropoffLocationType: dropoffLocationTypeEnum.optional(),
        dropoffLocationId: z.string().uuid().nullable().optional(),
        dropoffAdhocAddress: z.string().max(250).nullable().optional(),
        isExclusion: z.boolean().default(false),
        priority: z.enum(['preferred', 'available', 'blocked']).optional(),
        validFrom: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
        validUntil: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
        note: z.string().max(200).nullable().optional(),
      }),
    )
    .max(60),
});

export async function registerStudentRoutes(app: FastifyInstance): Promise<void> {
  const studentGuard = requireRole('student');

  app.get('/api/student/me', { preHandler: studentGuard }, async (request, reply) => {
    const studentId = request.authUser!.id;
    const res = await getPool().query<{
      id: string;
      email: string | null;
      full_name: string;
      phone: string | null;
      school_id: string | null;
      school_name: string | null;
      instructor_id: string | null;
      primary_instructor_id?: string | null;
      instructor_name: string | null;
      home_street: string | null;
      home_postal_code: string | null;
      home_city: string | null;
      home_lat?: number | null;
      home_lng?: number | null;
      default_branch_id: string | null;
      branch_name: string | null;
      branch_street: string | null;
      branch_postal_code: string | null;
      branch_city: string | null;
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
      student_status: string;
      account_status?: 'pending_activation' | 'active' | 'disabled';
      reminder_emails_enabled?: boolean;
      instructor_reminders_enabled?: boolean;
      min_cancel_notice_hours?: number;
      practical_exam_date?: Date | string | null;
      practical_exam_status?: PracticalExamStatus;
      practical_exam_visible_to_student?: boolean | null;
      estimated_remaining_regular_units?: number | null;
      exam_countdown_buffer_days?: number | null;
      practical_exam_has_time?: boolean | null;
      exam_auto_adjust_weekly_target?: boolean | null;
      practical_exam_failed_at?: Date | string | null;
      open_for_short_notice?: boolean | null;
      availability_reminder_opt_in?: boolean | null;
      allow_ride_buddy?: boolean | null;
      theory_exam_passed?: boolean | null;
      theory_exam_passed_date?: Date | string | null;
      basic_training_completed?: boolean | null;
      exam_readiness_approved?: boolean | null;
      onboarding_completed_at?: Date | string | null;
    }>(
      `SELECT
         u.id, u.email, u.full_name, u.phone, u.school_id,
         ds.name AS school_name,
         u.instructor_id, u.primary_instructor_id,
         COALESCE(prim.full_name, inst.full_name) AS instructor_name,
         COALESCE(prim.reminders_master_enabled, inst.reminders_master_enabled) AS instructor_reminders_enabled,
         COALESCE(prim.min_cancel_notice_hours, inst.min_cancel_notice_hours) AS min_cancel_notice_hours,
         u.home_street, u.home_postal_code, u.home_city, u.home_lat, u.home_lng,
         u.default_branch_id,
         b.name AS branch_name, b.street AS branch_street, b.postal_code AS branch_postal_code, b.city AS branch_city,
         u.license_class, u.completed_lessons_count,
         u.completed_regular_units, u.completed_overland_units, u.completed_highway_units,
         u.completed_night_units, u.completed_special_units,
         u.b197_switch_at_lesson,
         u.vehicle_override_id, u.secondary_vehicle_override_id, u.transmission_override,
         u.desired_lessons_per_week, u.lesson_duration_min, u.student_status,
         u.account_status, u.reminder_emails_enabled,
         u.practical_exam_date, u.practical_exam_status, u.practical_exam_visible_to_student,
         u.estimated_remaining_regular_units, u.exam_countdown_buffer_days,
         u.practical_exam_has_time, u.exam_auto_adjust_weekly_target,
         u.practical_exam_failed_at, u.open_for_short_notice, u.availability_reminder_opt_in,
         COALESCE(u.allow_ride_buddy, TRUE) AS allow_ride_buddy,
         COALESCE(u.theory_exam_passed, FALSE) AS theory_exam_passed,
         u.theory_exam_passed_date,
         COALESCE(u.basic_training_completed, FALSE) AS basic_training_completed,
         COALESCE(u.exam_readiness_approved, FALSE) AS exam_readiness_approved,
         u.onboarding_completed_at
       FROM users u
       LEFT JOIN driving_schools ds ON ds.id = u.school_id
       LEFT JOIN users inst ON inst.id = u.instructor_id
       LEFT JOIN users prim ON prim.id = u.primary_instructor_id
       LEFT JOIN branches b ON b.id = u.default_branch_id
       WHERE u.id = $1 AND u.role = 'student'`,
      [studentId],
    );

    const row = res.rows[0];
    const effectiveInstructorId = row?.primary_instructor_id ?? row?.instructor_id ?? null;
    const vehicleScopeId = row?.school_id ?? effectiveInstructorId;
    if (!row || !vehicleScopeId) {
      return reply.code(404).send({ error: 'Fahrschülerprofil nicht gefunden.' });
    }

    const [
      vehicles,
      rules,
      savedLocations,
      schoolBranchesRaw,
      schoolSpecialLocations,
      intensivePeriods,
      competencyAreas,
      competencyChecks,
      schoolExtRes,
      schoolChainExtRes,
      studentOfferOptRes,
      studentStageRes,
      b197MetaRes,
      portalPrefPolicyRes,
      cancelPolicyRes,
      customCancelHoursRes,
      portalLessons,
    ] = await Promise.all([
      loadInstructorVehicles(vehicleScopeId),
      effectiveInstructorId
        ? loadInstructorWorkRules(effectiveInstructorId)
        : loadInstructorWorkRules(vehicleScopeId),
      loadStudentSavedLocations(studentId).catch(() => []),
      loadInstructorBranches(vehicleScopeId).catch(() => []),
      loadSchoolSpecialLocations(vehicleScopeId).catch(() => []),
      loadIntensivePeriodsForStudent(studentId).catch(() => []),
      loadSchoolCompetencyAreas(vehicleScopeId).catch(() =>
        DEFAULT_COMPETENCY_AREAS.map((a) => ({ ...a })),
      ),
      loadStudentCompetencyChecks(studentId).catch(() => []),
      row.school_id
        ? getPool()
            .query<{
              auto_slot_swap_enabled?: boolean | null;
              auto_slot_swap_waive_fee_on_fill?: boolean | null;
            }>(
              'SELECT auto_slot_swap_enabled, auto_slot_swap_waive_fee_on_fill FROM driving_schools WHERE id = $1 LIMIT 1',
              [row.school_id],
            )
            .catch(() => ({
              rows: [] as Array<{
                auto_slot_swap_enabled?: boolean | null;
                auto_slot_swap_waive_fee_on_fill?: boolean | null;
              }>,
            }))
        : Promise.resolve({
            rows: [] as Array<{
              auto_slot_swap_enabled?: boolean | null;
              auto_slot_swap_waive_fee_on_fill?: boolean | null;
            }>,
          }),
      row.school_id
        ? getPool()
            .query<{
              overland_preferred_units?: number | null;
              highway_preferred_units?: number | null;
              night_preferred_units?: number | null;
              special_ride_chain_mode?: string | null;
            }>(
              `SELECT overland_preferred_units, highway_preferred_units,
                      night_preferred_units, special_ride_chain_mode
                 FROM driving_schools WHERE id = $1 LIMIT 1`,
              [row.school_id],
            )
            .catch(() => ({
              rows: [] as Array<{
                overland_preferred_units?: number | null;
                highway_preferred_units?: number | null;
                night_preferred_units?: number | null;
                special_ride_chain_mode?: string | null;
              }>,
            }))
        : Promise.resolve({
            rows: [] as Array<{
              overland_preferred_units?: number | null;
              highway_preferred_units?: number | null;
              night_preferred_units?: number | null;
              special_ride_chain_mode?: string | null;
            }>,
          }),
      getPool()
        .query<{ allow_spontaneous_slot_offers?: boolean | null }>(
          'SELECT allow_spontaneous_slot_offers FROM users WHERE id = $1 LIMIT 1',
          [studentId],
        )
        .catch(() => ({
          rows: [] as Array<{ allow_spontaneous_slot_offers?: boolean | null }>,
        })),
      getPool()
        .query<{
          reminder_24h_enabled?: boolean | null;
          reminder_2h_enabled?: boolean | null;
          reminder_push_enabled?: boolean | null;
          reminder_24h_default_enabled?: boolean | null;
          reminder_2h_default_enabled?: boolean | null;
        }>(
          `SELECT u.reminder_24h_enabled, u.reminder_2h_enabled, u.reminder_push_enabled,
                  ds.reminder_24h_default_enabled, ds.reminder_2h_default_enabled
             FROM users u
             LEFT JOIN driving_schools ds ON ds.id = u.school_id
            WHERE u.id = $1 LIMIT 1`,
          [studentId],
        )
        .catch(() => ({
          rows: [] as Array<{
            reminder_24h_enabled?: boolean | null;
            reminder_2h_enabled?: boolean | null;
            reminder_push_enabled?: boolean | null;
            reminder_24h_default_enabled?: boolean | null;
            reminder_2h_default_enabled?: boolean | null;
          }>,
        })),
      getPool()
        .query<{
          b197_certificate_issued_at?: Date | string | null;
          b197_certificate_number?: string | null;
          b197_required_manual_minutes?: number | null;
        }>(
          `SELECT u.b197_certificate_issued_at,
                  u.b197_certificate_number,
                  ds.b197_required_manual_minutes
             FROM users u
             LEFT JOIN driving_schools ds ON ds.id = u.school_id
            WHERE u.id = $1 LIMIT 1`,
          [studentId],
        )
        .catch(() => ({
          rows: [] as Array<{
            b197_certificate_issued_at?: Date | string | null;
            b197_certificate_number?: string | null;
            b197_required_manual_minutes?: number | null;
          }>,
        })),
      row.school_id
        ? getPool()
            .query<{ allow_student_preferred_slots?: boolean | null }>(
              'SELECT allow_student_preferred_slots FROM driving_schools WHERE id = $1 LIMIT 1',
              [row.school_id],
            )
            .catch(() => ({
              rows: [] as Array<{ allow_student_preferred_slots?: boolean | null }>,
            }))
        : Promise.resolve({
            rows: [] as Array<{ allow_student_preferred_slots?: boolean | null }>,
          }),
      row.school_id
        ? loadSchoolCancellationPolicy(row.school_id).catch(() => null)
        : Promise.resolve(null),
      getPool()
        .query<{ custom_free_cancellation_hours?: number | null }>(
          'SELECT custom_free_cancellation_hours FROM users WHERE id = $1 LIMIT 1',
          [studentId],
        )
        .catch(() => ({
          rows: [] as Array<{ custom_free_cancellation_hours?: number | null }>,
        })),
      loadStudentLessonsForPortal(studentId).catch(() => []),
    ]);
    const schoolExt = schoolExtRes.rows[0];
    const schoolChainExt = schoolChainExtRes.rows[0];
    const schoolSpecialRideChains = resolveSpecialRideChainConfig(
      schoolChainExt
        ? {
            overlandPreferredUnits: schoolChainExt.overland_preferred_units ?? undefined,
            highwayPreferredUnits: schoolChainExt.highway_preferred_units ?? undefined,
            nightPreferredUnits: schoolChainExt.night_preferred_units ?? undefined,
            specialRideChainMode:
              schoolChainExt.special_ride_chain_mode === 'strict_bundled'
                ? 'strict_bundled'
                : 'prefer_bundled',
          }
        : undefined,
    );
    const studentOfferOpt = studentOfferOptRes.rows[0]?.allow_spontaneous_slot_offers;
    const studentAllowSpont = studentOfferOpt ?? row.open_for_short_notice ?? true;
    const stg = studentStageRes.rows[0];
    const reminder24hEnabled = stg?.reminder_24h_enabled ?? stg?.reminder_24h_default_enabled ?? true;
    const reminder2hEnabled = stg?.reminder_2h_enabled ?? stg?.reminder_2h_default_enabled ?? false;
    const reminderPushEnabled = stg?.reminder_push_enabled ?? true;
    const b197Meta = b197MetaRes.rows[0];
    const b197CertificateIssuedAt = b197Meta?.b197_certificate_issued_at
      ? new Date(String(b197Meta.b197_certificate_issued_at)).toISOString()
      : null;
    const b197CertificateNumber = b197Meta?.b197_certificate_number ?? null;
    const b197RequiredMinutes = Math.max(
      45,
      Math.round(
        b197Meta?.b197_required_manual_minutes ??
          (rules.b197ManualLessonCount
            ? rules.b197ManualLessonCount * 45
            : DEFAULT_B197_REQUIRED_MINUTES),
      ),
    );
    const b197Progress =
      row.license_class === 'B197'
        ? computeStudentB197Progress({
            licenseClass: 'B197',
            requiredManualMinutes: b197RequiredMinutes,
            b197CertificateIssuedAt,
            b197CertificateNumber,
            rides: portalLessons.map((l) => ({
              id: l.id,
              date: l.date,
              startTime: l.startTime,
              durationMin: l.durationMin,
              category: l.category,
              status: l.status,
              transmission: l.transmission,
              transmissionUsed: l.transmissionUsed ?? null,
              manualMinutes: l.manualMinutes ?? null,
              signatureStatus: l.signatureStatus ?? 'unsigned',
              isB197TestDrive: Boolean(l.isB197TestDrive),
              b197TestDriveDurationMin: l.b197TestDriveDurationMin ?? null,
              b197TestDriveUrbanRuralConfirmed: Boolean(l.b197TestDriveUrbanRuralConfirmed),
              b197TestDrivePassed: Boolean(l.b197TestDrivePassed),
              instructorName: l.instructorName ?? null,
              vehicleCode: l.vehicleCode ?? null,
            })),
          })
        : null;
    const schoolReminder24hDefaultEnabled = stg?.reminder_24h_default_enabled ?? true;
    const schoolReminder2hDefaultEnabled = stg?.reminder_2h_default_enabled ?? false;
    const schoolBranches = schoolBranchesRaw
      .filter((b) => b.isActive)
      .map((b) => ({
        id: b.id,
        name: b.name,
        street: b.street,
        postalCode: b.postalCode,
        city: b.city,
        lat: b.lat,
        lng: b.lng,
      }));
    const activeSpecialLocations = schoolSpecialLocations.filter((sp) => sp.isActive);

    const regularUnits = row.completed_regular_units ?? row.completed_lessons_count ?? 0;
    const nextLessonVehicle = resolveRequiredVehicle({
      student: {
        licenseClass: row.license_class,
        completedLessonsCount: regularUnits,
        completedRegularUnits: regularUnits,
        b197SwitchAtLesson: row.b197_switch_at_lesson,
        vehicleOverrideId: row.vehicle_override_id,
        secondaryVehicleOverrideId: row.secondary_vehicle_override_id,
        transmissionOverride: row.transmission_override,
      },
      vehicles,
      rules,
    });

    const effectiveSwitchAt =
      row.b197_switch_at_lesson ?? rules.b197ManualFromLesson ?? 5;

    const rawExamStatus: PracticalExamStatus = row.practical_exam_status ?? 'none';
    const visibleToStudent = row.practical_exam_visible_to_student !== false;
    let studentExamCountdown = null;

    if (visibleToStudent && rawExamStatus !== 'none') {
      const [avRes, schoolLessons, blockedPeriods, branches] = await Promise.all([
        getPool()
          .query<{
            id: string;
            student_id: string;
            day_of_week: number | null;
            specific_date: string | null;
            start_time: string;
            end_time: string;
            pickup_override_address: string | null;
            is_exclusion: boolean;
            note: string | null;
          }>('SELECT * FROM student_availabilities WHERE student_id = $1', [studentId])
          .catch(() => ({
            rows: [] as Array<{
              id: string;
              student_id: string;
              day_of_week: number | null;
              specific_date: string | null;
              start_time: string;
              end_time: string;
              pickup_override_address: string | null;
              is_exclusion: boolean;
              note: string | null;
            }>,
          })),
        loadSchoolLessons(vehicleScopeId, vehicles).catch(() => []),
        (effectiveInstructorId
          ? loadInstructorBlockedPeriods(effectiveInstructorId)
          : Promise.resolve([])
        ).catch(() => []),
        loadInstructorBranches(vehicleScopeId).catch(() => []),
      ]);

      const availabilities: AvailabilitySlotDto[] = avRes.rows.map((a) => ({
        id: a.id,
        studentId: a.student_id,
        dayOfWeek: a.day_of_week,
        specificDate: a.specific_date ? String(a.specific_date).slice(0, 10) : null,
        startTime: normalizePgTime(String(a.start_time)),
        endTime: normalizePgTime(String(a.end_time)),
        pickupOverrideAddress: a.pickup_override_address,
        isExclusion: a.is_exclusion,
        note: a.note,
      }));

      const { examDateIso, examTime } = extractBerlinDateAndTime(
        row.practical_exam_date ?? null,
        row.practical_exam_has_time ?? false,
      );
      const failedAtIso = row.practical_exam_failed_at
        ? extractBerlinDateAndTime(row.practical_exam_failed_at, false).examDateIso
        : null;

      studentExamCountdown = computeStudentExamCountdown({
        student: {
          id: row.id,
          licenseClass: row.license_class,
          completedOverlandUnits: row.completed_overland_units ?? 0,
          completedHighwayUnits: row.completed_highway_units ?? 0,
          completedNightUnits: row.completed_night_units ?? 0,
          completedSpecialUnits: row.completed_special_units ?? 0,
          desiredLessonsPerWeek: row.desired_lessons_per_week,
          lessonDurationMin: row.lesson_duration_min,
          availabilities,
          practicalExamDate: examDateIso,
          practicalExamTime: examTime,
          practicalExamHasTime: Boolean(row.practical_exam_has_time),
          practicalExamStatus: rawExamStatus,
          estimatedRemainingRegularUnits: Number(
            row.estimated_remaining_regular_units ?? 0,
          ),
          examCountdownBufferDays: Number(row.exam_countdown_buffer_days ?? 2),
          examAutoAdjustWeeklyTarget: Boolean(row.exam_auto_adjust_weekly_target),
          practicalExamFailedAt: failedAtIso,
        },
        schoolLessons,
        workRules: rules,
        blockedPeriods,
        branches,
      });
    }

    return {
      profile: {
        id: row.id,
        email: row.email,
        fullName: row.full_name,
        phone: row.phone,
        schoolName: row.school_name ?? null,
        instructorName: row.instructor_name ?? 'Fahrschule',
        homeAddress: {
          street: row.home_street ?? '',
          postalCode: row.home_postal_code ?? '',
          city: row.home_city ?? '',
          lat: row.home_lat ?? null,
          lng: row.home_lng ?? null,
        },
        defaultBranch: row.default_branch_id
          ? {
              id: row.default_branch_id,
              name: row.branch_name ?? '',
              street: row.branch_street ?? '',
              postalCode: row.branch_postal_code ?? '',
              city: row.branch_city ?? '',
            }
          : null,
        licenseClass: row.license_class,
        completedLessonsCount: regularUnits,
        completedCounts: {
          regular: regularUnits,
          overland: row.completed_overland_units ?? 0,
          highway: row.completed_highway_units ?? 0,
          night: row.completed_night_units ?? 0,
          specialClass: row.completed_special_units ?? 0,
        },
        requiredSpecialUnits: getRequiredSpecialUnits(row.license_class),
        b197SwitchAtLesson: effectiveSwitchAt,
        desiredLessonsPerWeek: row.desired_lessons_per_week,
        lessonDurationMin: row.lesson_duration_min,
        studentStatus: row.student_status,
        accountStatus: row.account_status ?? 'active',
        reminderEmailsEnabled: row.reminder_emails_enabled ?? true,
        reminder24hEnabled: Boolean(reminder24hEnabled),
        reminder2hEnabled: Boolean(reminder2hEnabled),
        reminderPushEnabled: Boolean(reminderPushEnabled),
        schoolReminder24hDefaultEnabled: Boolean(schoolReminder24hDefaultEnabled),
        schoolReminder2hDefaultEnabled: Boolean(schoolReminder2hDefaultEnabled),
        instructorRemindersEnabled: row.instructor_reminders_enabled ?? true,
        minCancelNoticeHours: row.min_cancel_notice_hours ?? 24,
        nextLessonVehicle,
        b197Rule: {
          manualFromLesson: effectiveSwitchAt,
          manualLessonCount: rules.b197ManualLessonCount,
        },
        practicalExamStatus: visibleToStudent ? rawExamStatus : 'none',
        examCountdown: studentExamCountdown,
        openForShortNotice: row.open_for_short_notice ?? true,
        allowSpontaneousSlotOffers: Boolean(studentAllowSpont),
        schoolAutoSlotSwapEnabled: Boolean(schoolExt?.auto_slot_swap_enabled),
        schoolAutoSlotSwapWaiveFeeOnFill: schoolExt?.auto_slot_swap_waive_fee_on_fill ?? true,
        schoolSpecialRideChains,
        availabilityReminderOptIn: row.availability_reminder_opt_in ?? true,
        allowRideBuddy: row.allow_ride_buddy !== false,
        theoryExamPassed: Boolean(row.theory_exam_passed),
        theoryExamPassedDate: row.theory_exam_passed_date
          ? String(row.theory_exam_passed_date).slice(0, 10)
          : null,
        basicTrainingCompleted: Boolean(row.basic_training_completed),
        examReadinessApproved: Boolean(row.exam_readiness_approved),
        estimatedRemainingRegularUnits: Number(row.estimated_remaining_regular_units ?? 0),
        b197ManualUnitsCompleted: b197Progress
          ? b197Progress.completedManualUnits
          : portalLessons
              .filter(
                (l) =>
                  l.status === 'completed' &&
                  l.category !== 'practical_exam' &&
                  (l.transmission === 'manual' || l.vehicleType === 'car_manual'),
              )
              .reduce(
                (acc, l) =>
                  acc +
                  Math.max(
                    1,
                    Math.round((l.durationMin || row.lesson_duration_min || 45) / (row.lesson_duration_min || 45)),
                  ),
                0,
              ),
        b197ManualUnitsTarget: b197Progress
          ? b197Progress.requiredUnits
          : Math.max(1, rules.b197ManualLessonCount ?? 10),
        b197CertificateIssuedAt,
        b197CertificateNumber,
        ...(b197Progress ? { b197Progress } : {}),
        allowStudentPreferredSlots:
          portalPrefPolicyRes.rows[0]?.allow_student_preferred_slots ?? true,
        ...(cancelPolicyRes?.hasMigration041
          ? { cancellationPolicy: cancelPolicyRes.policy }
          : {}),
        ...(customCancelHoursRes.rows[0]?.custom_free_cancellation_hours !== undefined
          ? {
              customFreeCancellationHours:
                customCancelHoursRes.rows[0].custom_free_cancellation_hours,
            }
          : {}),
        preferredLanguage: await loadUserPreferredLanguage(studentId),
        messagingPreferences: await loadStudentMessagingPreferences(studentId).catch(() => undefined),
        intensivePeriods,
        savedLocations,
        schoolBranches,
        schoolSpecialLocations: activeSpecialLocations,
        competencyAreas,
        competencyChecks,
        onboardingCompletedAt: row.onboarding_completed_at
          ? new Date(row.onboarding_completed_at).toISOString()
          : null,
      },
    };
  });

  const loadStudentLessons = (studentId: string) => loadStudentLessonsForPortal(studentId);

  app.get('/api/student/lessons', { preHandler: studentGuard }, async (request) => {
    return { lessons: await loadStudentLessons(request.authUser!.id) };
  });

  app.get('/api/student/rides', { preHandler: studentGuard }, async (request) => {
    const rides = await loadStudentLessons(request.authUser!.id);
    return { rides, lessons: rides };
  });

  app.patch('/api/student/preferences', { preHandler: studentGuard }, async (request, reply) => {
    const schema = z
      .object({
        reminderEmailsEnabled: z.boolean().optional(),
        reminder24hEnabled: z.boolean().optional(),
        reminder2hEnabled: z.boolean().optional(),
        reminderPushEnabled: z.boolean().optional(),
        openForShortNotice: z.boolean().optional(),
        allowSpontaneousSlotOffers: z.boolean().optional(),
        availabilityReminderOptIn: z.boolean().optional(),
        allowRideBuddy: z.boolean().optional(),
        preferredLanguage: z.enum(SUPPORTED_LANGUAGES as ['de', ...SupportedLanguage[]]).optional(),
      })
      .refine(
        (v) =>
          v.reminderEmailsEnabled !== undefined ||
          v.reminder24hEnabled !== undefined ||
          v.reminder2hEnabled !== undefined ||
          v.reminderPushEnabled !== undefined ||
          v.openForShortNotice !== undefined ||
          v.allowSpontaneousSlotOffers !== undefined ||
          v.availabilityReminderOptIn !== undefined ||
          v.allowRideBuddy !== undefined ||
          v.preferredLanguage !== undefined,
        { message: 'Mindestens eine Einstellung muss angegeben werden.' },
      );
    const parsed = schema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: 'Ungültige Benachrichtigungseinstellung.' });
    }
    const studentId = request.authUser!.id;
    const {
      reminderEmailsEnabled,
      reminder24hEnabled,
      reminder2hEnabled,
      reminderPushEnabled,
      openForShortNotice,
      allowSpontaneousSlotOffers,
      availabilityReminderOptIn,
      allowRideBuddy,
      preferredLanguage,
    } = parsed.data;
    const effectiveShortNotice = allowSpontaneousSlotOffers ?? openForShortNotice;

    const updates: string[] = [];
    const params: unknown[] = [];
    if (reminderEmailsEnabled !== undefined) {
      params.push(reminderEmailsEnabled);
      updates.push(`reminder_emails_enabled = $${params.length}`);
    }
    if (effectiveShortNotice !== undefined) {
      params.push(effectiveShortNotice);
      updates.push(`open_for_short_notice = $${params.length}`);
    }
    if (availabilityReminderOptIn !== undefined) {
      params.push(availabilityReminderOptIn);
      updates.push(`availability_reminder_opt_in = $${params.length}`);
    }
    if (allowRideBuddy !== undefined) {
      params.push(allowRideBuddy);
      updates.push(`allow_ride_buddy = $${params.length}`);
    }
    if (updates.length > 0) {
      params.push(studentId);
      await getPool().query(
        `UPDATE users SET ${updates.join(', ')}, updated_at = NOW() WHERE id = $${params.length} AND role = 'student'`,
        params,
      );
    }

    if (
      reminder24hEnabled !== undefined ||
      reminder2hEnabled !== undefined ||
      reminderPushEnabled !== undefined
    ) {
      await getPool()
        .query(
          `UPDATE users
              SET reminder_24h_enabled = COALESCE($1, reminder_24h_enabled),
                  reminder_2h_enabled = COALESCE($2, reminder_2h_enabled),
                  reminder_push_enabled = COALESCE($3, reminder_push_enabled),
                  updated_at = NOW()
            WHERE id = $4 AND role = 'student'`,
          [
            reminder24hEnabled ?? null,
            reminder2hEnabled ?? null,
            reminderPushEnabled ?? null,
            studentId,
          ],
        )
        .catch(() => {});
    }

    if (effectiveShortNotice !== undefined) {
      await getPool()
        .query(
          `UPDATE users SET allow_spontaneous_slot_offers = $1 WHERE id = $2 AND role = 'student'`,
          [effectiveShortNotice, studentId],
        )
        .catch(() => {});
    }

    if (preferredLanguage !== undefined) {
      await getPool()
        .query(
          `UPDATE users SET preferred_language = $1, updated_at = NOW() WHERE id = $2 AND role = 'student'`,
          [preferredLanguage, studentId],
        )
        .catch(() => {});
    }

    if (
      reminderEmailsEnabled === true ||
      reminder24hEnabled !== undefined ||
      reminder2hEnabled !== undefined ||
      reminderPushEnabled !== undefined
    ) {
      await resyncUpcomingRemindersForStudent(studentId).catch(() => {});
    } else if (reminderEmailsEnabled === false) {
      await cancelPendingRemindersForStudent(
        studentId,
        'Vom Fahrschüler im Portal deaktiviert',
      ).catch(() => {});
    }

    return reply.send({
      ...(reminderEmailsEnabled !== undefined ? { reminderEmailsEnabled } : {}),
      ...(reminder24hEnabled !== undefined ? { reminder24hEnabled } : {}),
      ...(reminder2hEnabled !== undefined ? { reminder2hEnabled } : {}),
      ...(reminderPushEnabled !== undefined ? { reminderPushEnabled } : {}),
      ...(effectiveShortNotice !== undefined
        ? {
            openForShortNotice: effectiveShortNotice,
            allowSpontaneousSlotOffers: effectiveShortNotice,
          }
        : {}),
      ...(availabilityReminderOptIn !== undefined ? { availabilityReminderOptIn } : {}),
      ...(allowRideBuddy !== undefined ? { allowRideBuddy } : {}),
      ...(preferredLanguage !== undefined ? { preferredLanguage } : {}),
    });
  });

  // Student-scoped Web Push subscription management (#15)
  const studentPushSubscribeSchema = z.object({
    endpoint: z.string().trim().min(10).max(2048),
    keys: z.object({
      p256dh: z.string().trim().min(16).max(512),
      auth: z.string().trim().min(8).max(256),
    }),
    deviceLabel: z.string().trim().max(120).optional(),
  });
  const studentPushUnsubscribeSchema = z.object({
    endpoint: z.string().trim().min(10).max(2048),
  });

  app.get('/api/student/push/vapid-public-key', { preHandler: studentGuard }, async (_req, reply) => {
    const vapid = getVapidConfig();
    return reply.send({
      configured: vapid.configured,
      publicKey: vapid.configured ? vapid.publicKey : null,
    });
  });

  app.get('/api/student/push/subscriptions', { preHandler: studentGuard }, async (request, reply) => {
    const userId = request.authUser!.id;
    const vapid = getVapidConfig();
    const subscriptions = await listUserPushSubscriptions(userId);
    return reply.send({
      configured: vapid.configured,
      publicKey: vapid.configured ? vapid.publicKey : null,
      subscriptions,
    });
  });

  app.post('/api/student/push/subscribe', { preHandler: studentGuard }, async (request, reply) => {
    const parsed = studentPushSubscribeSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({
        error: parsed.error.issues[0]?.message || 'Ungültige Push-Subscription.',
      });
    }
    const { endpoint, keys, deviceLabel } = parsed.data;
    if (!isValidPushEndpointUrl(endpoint)) {
      return reply.code(400).send({
        error: 'Ungültiger Push-Endpunkt: nur öffentliche HTTPS-Push-URLs sind zulässig.',
      });
    }
    const userId = request.authUser!.id;
    const schoolId = request.authUser!.schoolId || userId;
    const effectiveLabel =
      deviceLabel?.trim() || deriveDeviceLabelFromUserAgent(request.headers['user-agent']);
    const upsertRes = await getPool().query<StoredPushSubscriptionRow>(
      `INSERT INTO push_subscriptions (
         user_id, school_id, endpoint, p256dh_key, auth_key, device_label, is_active
       ) VALUES ($1, $2, $3, $4, $5, $6, TRUE)
       ON CONFLICT (endpoint) DO UPDATE
         SET user_id = EXCLUDED.user_id,
             school_id = EXCLUDED.school_id,
             p256dh_key = EXCLUDED.p256dh_key,
             auth_key = EXCLUDED.auth_key,
             device_label = EXCLUDED.device_label,
             is_active = TRUE
       RETURNING id, user_id, school_id, endpoint, p256dh_key, auth_key, device_label,
                 is_active, last_used_at, created_at`,
      [userId, schoolId, endpoint, keys.p256dh, keys.auth, effectiveLabel],
    );
    const savedRow = upsertRes.rows[0];
    const subscription = savedRow ? mapPushSubscriptionRow(savedRow) : null;
    const subscriptions = await listUserPushSubscriptions(userId);
    return reply.code(201).send({ subscription, subscriptions });
  });

  app.post('/api/student/push/unsubscribe', { preHandler: studentGuard }, async (request, reply) => {
    const parsed = studentPushUnsubscribeSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: 'Ungültiger Push-Endpunkt.' });
    }
    const userId = request.authUser!.id;
    const delRes = await getPool().query<{ id: string }>(
      'DELETE FROM push_subscriptions WHERE endpoint = $1 AND user_id = $2 RETURNING id',
      [parsed.data.endpoint, userId],
    );
    const subscriptions = await listUserPushSubscriptions(userId);
    return reply.send({ ok: true, removed: (delRes.rowCount ?? 0) > 0, subscriptions });
  });

  app.delete('/api/student/push/subscriptions/:id', { preHandler: studentGuard }, async (request, reply) => {
    const { id } = request.params as { id: string };
    if (!z.string().uuid().safeParse(id).success) {
      return reply.code(400).send({ error: 'Ungültige Geräte-ID.' });
    }
    const userId = request.authUser!.id;
    const delRes = await getPool().query<{ id: string }>(
      'DELETE FROM push_subscriptions WHERE id = $1 AND user_id = $2 RETURNING id',
      [id, userId],
    );
    if ((delRes.rowCount ?? 0) === 0) {
      return reply.code(404).send({ error: 'Push-Gerät nicht gefunden.' });
    }
    const subscriptions = await listUserPushSubscriptions(userId);
    return reply.send({ ok: true, subscriptions });
  });

  app.patch('/api/student/home-address', { preHandler: studentGuard }, async (request, reply) => {
    const schema = z
      .object({
        address: z.string().max(300).optional(),
        street: z.string().max(200).default(''),
        postalCode: z.string().max(20).default(''),
        city: z.string().max(120).default(''),
      })
      .refine(
        (d) => Boolean(d.address?.trim() || d.street.trim() || d.postalCode.trim() || d.city.trim()),
        { message: 'Bitte eine gültige Wohnadresse eingeben.' },
      );
    const parsed = schema.safeParse(request.body ?? {});
    if (!parsed.success) {
      return reply.code(400).send({
        error: parsed.error.issues[0]?.message || 'Ungültige Wohnadresse.',
      });
    }

    const d = parsed.data;
    const addr = d.address?.trim()
      ? parseSingleLineAddress(d.address)
      : !d.postalCode.trim() && !d.city.trim() && d.street.trim()
        ? parseSingleLineAddress(d.street)
        : { street: d.street.trim(), postalCode: d.postalCode.trim(), city: d.city.trim() };

    const studentId = request.authUser!.id;
    let geocodingMode: 'address' | 'postal_only' = 'address';
    if (request.authUser!.instructorId) {
      try {
        const rules = await loadInstructorWorkRules(request.authUser!.instructorId);
        geocodingMode = rules.routingSettings.geocodingMode;
      } catch {
        // ignore
      }
    }
    const geo = await geocodeAddressServer(addr, geocodingMode);
    const lat = geo?.lat ?? null;
    const lng = geo?.lng ?? null;

    await withTransaction(async (client) => {
      await client.query(
        `UPDATE users
            SET home_street = $1,
                home_postal_code = $2,
                home_city = $3,
                home_lat = $4,
                home_lng = $5,
                geocoding_status = $6,
                updated_at = NOW()
          WHERE id = $7 AND role = 'student'`,
        [
          addr.street,
          addr.postalCode,
          addr.city,
          lat,
          lng,
          geo ? 'resolved' : 'failed',
          studentId,
        ],
      );
      await syncStudentDefaultHomeLocation({
        studentId,
        street: addr.street,
        postalCode: addr.postalCode,
        city: addr.city,
        lat,
        lng,
        db: client,
      });
    });

    await recordSecurityAuditEvent({
      eventType: 'STUDENT_HOME_ADDRESS_UPDATED',
      userId: studentId,
      ip: extractClientIp(request),
      details: { resolvedCoords: Boolean(geo) },
    });

    const savedLocations = await loadStudentSavedLocations(studentId).catch(() => []);
    return reply.send({
      homeAddress: {
        street: addr.street,
        postalCode: addr.postalCode,
        city: addr.city,
        lat,
        lng,
      },
      savedLocations,
      geocodingWarning: geo ? null : GEOCODING_FAILED_WARNING,
    });
  });

  app.post('/api/student/onboarding/complete', { preHandler: studentGuard }, async (request, reply) => {
    const studentId = request.authUser!.id;
    const nowIso = new Date().toISOString();
    const res = await getPool().query<{ onboarding_completed_at: Date | string }>(
      `UPDATE users
          SET onboarding_completed_at = COALESCE(onboarding_completed_at, NOW()),
              updated_at = NOW()
        WHERE id = $1 AND role = 'student'
        RETURNING onboarding_completed_at`,
      [studentId],
    );
    const completedAt = res.rows[0]?.onboarding_completed_at
      ? new Date(res.rows[0].onboarding_completed_at).toISOString()
      : nowIso;

    await recordSecurityAuditEvent({
      eventType: 'STUDENT_ONBOARDING_COMPLETED',
      userId: studentId,
      ip: extractClientIp(request),
    });

    return reply.send({ onboardingCompletedAt: completedAt });
  });

  app.patch('/api/student/lessons/:id/status', { preHandler: studentGuard }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const statusSchema = z.object({
      status: z.enum(STUDENT_ACTION_STATUSES),
      reason: z.string().max(400).optional(),
      acknowledgeCancellationFee: z.boolean().optional(),
    });
    const parsed = statusSchema.safeParse(request.body);
    if (!z.string().uuid().safeParse(id).success || !parsed.success) {
      return reply.code(400).send({ error: 'Ungültiger Termin-Status.' });
    }

    const studentId = request.authUser!.id;
    const curRes = await getPool().query<{
      id: string;
      school_id?: string | null;
      instructor_id: string;
      lesson_date: string;
      start_time: string;
      status: LessonStatus;
      ai_note: string | null;
      min_cancel_notice_hours: number | null;
      is_published?: boolean | null;
    }>(
      `SELECT pr.id, pr.instructor_id,
              to_char(pr.lesson_date, 'YYYY-MM-DD') AS lesson_date,
              pr.start_time, pr.status, pr.ai_note,
              inst.min_cancel_notice_hours,
              COALESCE(pr.is_published, TRUE) AS is_published,
              pr.school_id
         FROM planned_rides pr
         LEFT JOIN users inst ON inst.id = pr.instructor_id
        WHERE pr.id = $1 AND pr.student_id = $2`,
      [id, studentId],
    );

    if (curRes.rowCount === 0 || curRes.rows[0]?.is_published === false) {
      return reply.code(404).send({ error: 'Fahrstunde nicht gefunden.' });
    }

    const row = curRes.rows[0];
    const lessonDateIso = String(row.lesson_date).slice(0, 10);
    const decision = resolveStudentStatusChange({
      currentStatus: row.status,
      requestedStatus: parsed.data.status,
      lessonDate: lessonDateIso,
      todayIso: getBerlinTodayIso(),
      currentNote: row.ai_note,
      reason: parsed.data.reason,
    });

    if (!decision.ok) {
      return reply.code(400).send({ error: decision.error });
    }

    const cancelledAtIso = new Date().toISOString();
    let isShortNotice = false;
    const minCancelNoticeHours = Number(row.min_cancel_notice_hours ?? 24);
    const effectiveSchoolId = row.school_id ?? request.authUser!.schoolId ?? row.instructor_id;
    let persistedStatus: LessonStatus = decision.nextStatus;
    let autoSwapConfigEnabled = false;
    let effectiveFreeCancellationHours = minCancelNoticeHours;
    let effectiveRuleLabel = `Standard-Frist (${minCancelNoticeHours} Std.)`;
    let billableReason: string | null = null;
    let withinStandbyWindow = false;

    const cancelPolicyLoaded = effectiveSchoolId
      ? await loadSchoolCancellationPolicy(effectiveSchoolId).catch(() => null)
      : null;

    if (decision.nextStatus === 'cancelled_by_student') {
      const stuCancelMetaRes = await getPool()
        .query<{ license_class?: LicenseClass | null; custom_free_cancellation_hours?: number | null }>(
          'SELECT license_class, custom_free_cancellation_hours FROM users WHERE id = $1 LIMIT 1',
          [studentId],
        )
        .catch(() => ({
          rows: [] as Array<{
            license_class?: LicenseClass | null;
            custom_free_cancellation_hours?: number | null;
          }>,
        }));
      const stuCancelMeta = stuCancelMetaRes.rows[0];
      const cancelEval = evaluateCancellationPolicy({
        lessonDateIso,
        startTime: normalizePgTime(row.start_time),
        policy: cancelPolicyLoaded?.hasMigration041
          ? cancelPolicyLoaded.policy
          : {
              freeCancellationHours: minCancelNoticeHours,
              billableOnLateCancel: false,
              autoTriggerStandbyRadar: false,
            },
        studentLicenseClass: stuCancelMeta?.license_class ?? null,
        studentCustomFreeCancellationHours:
          stuCancelMeta?.custom_free_cancellation_hours ?? null,
        instructorMinCancelNoticeHours: minCancelNoticeHours,
      });
      isShortNotice = cancelEval.isLateCancellation;
      effectiveFreeCancellationHours = cancelEval.effectiveFreeCancellationHours;
      effectiveRuleLabel = cancelEval.effectiveRuleLabel;
      withinStandbyWindow = cancelEval.withinStandbyRadarWindow;

      if (cancelPolicyLoaded?.hasMigration041 && cancelEval.isBillable) {
        if (parsed.data.acknowledgeCancellationFee === false) {
          return reply.code(400).send({
            error:
              'Bitte bestätige vor der verbindlichen Absage den Hinweis zur möglichen Ausfallgebühr.',
          });
        }
        persistedStatus = 'cancelled_billable';
        billableReason = cancelEval.billableReason;
      }

      if (isShortNotice && effectiveSchoolId) {
        const swapCfg = await loadAutoSlotSwapConfig(effectiveSchoolId).catch(() => null);
        if (swapCfg?.enabled) {
          autoSwapConfigEnabled = true;
          if (swapCfg.waiveFeeOnFill) {
            persistedStatus = 'cancelled_billable';
            if (!billableReason) {
              billableReason = cancelEval.billableReason ?? `Kurzfristige Absage (< ${effectiveFreeCancellationHours} Std.)`;
            }
          }
        }
      }
    }

    await getPool().query(
      `UPDATE planned_rides
       SET status = $1,
           ai_note = $2,
           cancellation_reason = CASE WHEN $3 = 'cancelled_by_student' THEN $4 ELSE cancellation_reason END,
           cancelled_at = CASE WHEN $3 = 'cancelled_by_student' THEN $5::timestamptz ELSE cancelled_at END,
           updated_at = NOW()
       WHERE id = $6 AND student_id = $7`,
      [
        persistedStatus,
        decision.nextNote,
        decision.nextStatus,
        decision.cleanReason,
        cancelledAtIso,
        id,
        studentId,
      ],
    );

    const ipHash = hashIpForConsent(extractClientIp(request));
    if (decision.nextStatus === 'cancelled_by_student' && cancelPolicyLoaded?.hasMigration041) {
      await getPool()
        .query(
          `UPDATE planned_rides
              SET cancellation_actor = 'student',
                  billable_reason = $1,
                  cancellation_ip_hash = $2,
                  cancellation_fee_acknowledged = $3
            WHERE id = $4 AND student_id = $5`,
          [
            persistedStatus === 'cancelled_billable' ? billableReason : null,
            ipHash,
            Boolean(parsed.data.acknowledgeCancellationFee),
            id,
            studentId,
          ],
        )
        .catch(() => {});
    }

    let autoSlotSwapResult: { triggered: boolean; offersSentCount: number } = {
      triggered: false,
      offersSentCount: 0,
    };
    let standbyRadarResult: StandbyRadarTriggerResult = {
      triggered: false,
      candidateCount: 0,
      topCandidates: [],
      pushSentDevices: 0,
    };

    if (decision.nextStatus === 'cancelled_by_student') {
      await cancelRideReminderJobs(id, 'Vom Fahrschüler abgesagt').catch(() => {});
      await enqueueStudentCancellationAlert({
        lessonId: id,
        reason: decision.cleanReason,
        isShortNotice,
        minCancelNoticeHours: effectiveFreeCancellationHours,
        cancelledAtIso,
      }).catch(() => {});

      if (
        cancelPolicyLoaded?.hasMigration041 &&
        cancelPolicyLoaded.policy.autoTriggerStandbyRadar &&
        withinStandbyWindow &&
        effectiveSchoolId
      ) {
        standbyRadarResult = await computeAndStoreStandbyRadarForCancelledRide({
          schoolId: effectiveSchoolId,
          cancelledRideId: id,
          cancelledByStudentId: studentId,
          isBillable: persistedStatus === 'cancelled_billable',
        }).catch(() => ({
          triggered: false,
          candidateCount: 0,
          topCandidates: [],
          pushSentDevices: 0,
        }));
      }

      if (standbyRadarResult.pushSentDevices === 0) {
        await enqueueStudentCancellationPush({
          lessonId: id,
          isShortNotice,
          cancelledAtIso,
        }).catch(() => {});
      }

      if (isShortNotice && autoSwapConfigEnabled && effectiveSchoolId) {
        const swapRes = await triggerAutoSlotSwapForCancelledRide({
          schoolId: effectiveSchoolId,
          cancelledRideId: id,
          cancelledByStudentId: studentId,
        }).catch(() => ({ triggered: false, reason: 'error', offersCreated: 0, offerIds: [] }));
        autoSlotSwapResult = {
          triggered: swapRes.triggered,
          offersSentCount: swapRes.offersCreated,
        };
      }
      triggerNotificationWorkerSoon();
      await recordSecurityAuditEvent({
        eventType: 'STUDENT_CANCELLED_LESSON',
        userId: studentId,
        email: request.authUser!.email,
        ip: extractClientIp(request),
        details: {
          lessonId: id,
          instructorId: row.instructor_id,
          persistedStatus,
          isShortNotice,
          isBillable: persistedStatus === 'cancelled_billable',
          billableReason,
          ipHash,
          cancellationFeeAcknowledged: Boolean(parsed.data.acknowledgeCancellationFee),
          hasReason: Boolean(decision.cleanReason),
          autoSlotSwapTriggered: autoSlotSwapResult.triggered,
          autoSlotSwapOffersCount: autoSlotSwapResult.offersSentCount,
          standbyRadarTriggered: standbyRadarResult.triggered,
          standbyCandidatesCount: standbyRadarResult.candidateCount,
        },
      });
    } else {
      await syncRideReminderJob(id).catch(() => {});
    }

    return reply.send({
      lessons: await loadStudentLessons(studentId),
      isShortNotice,
      isBillable: persistedStatus === 'cancelled_billable',
      billableReason: persistedStatus === 'cancelled_billable' ? billableReason : null,
      minCancelNoticeHours: effectiveFreeCancellationHours,
      effectiveFreeCancellationHours,
      effectiveRuleLabel,
      autoSlotSwap: autoSlotSwapResult,
      standbyRadar: standbyRadarResult,
    });
  });

  const loadOwnAvailabilities = async (studentId: string): Promise<AvailabilitySlotDto[]> => {
    const res = await getPool().query<{
      id: string;
      student_id: string;
      day_of_week: number | null;
      specific_date: string | null;
      start_time: string;
      end_time: string;
      pickup_override_address: string | null;
      pickup_override_lat: number | null;
      pickup_override_lng: number | null;
      pickup_location_type?: AvailabilityPickupLocationType | null;
      pickup_location_id?: string | null;
      pickup_adhoc_address?: string | null;
      pickup_adhoc_lat?: number | null;
      pickup_adhoc_lng?: number | null;
      dropoff_location_type?: AvailabilityDropoffLocationType | null;
      dropoff_location_id?: string | null;
      dropoff_adhoc_address?: string | null;
      dropoff_adhoc_lat?: number | null;
      dropoff_adhoc_lng?: number | null;
      is_exclusion: boolean;
      priority?: 'preferred' | 'available' | 'blocked' | null;
      valid_from?: Date | string | null;
      valid_until?: Date | string | null;
      note: string | null;
    }>(
      'SELECT * FROM student_availabilities WHERE student_id = $1 ORDER BY specific_date ASC NULLS LAST, day_of_week ASC NULLS LAST, start_time ASC',
      [studentId],
    );

    return res.rows.map((a) => {
      const legacyOverride = a.pickup_override_address ?? null;
      const pickupAdhoc = a.pickup_adhoc_address ?? legacyOverride ?? null;
      const pickupType: AvailabilityPickupLocationType =
        a.pickup_location_type ?? (pickupAdhoc ? 'custom_adhoc' : 'student_location');
      const dropoffType: AvailabilityDropoffLocationType =
        a.dropoff_location_type ?? 'same_as_pickup';
      return {
        id: a.id,
        studentId: a.student_id,
        dayOfWeek: a.day_of_week,
        specificDate: a.specific_date ? String(a.specific_date).slice(0, 10) : null,
        startTime: normalizePgTime(String(a.start_time)),
        endTime: normalizePgTime(String(a.end_time)),
        pickupOverrideAddress: legacyOverride,
        pickupOverrideLat: a.pickup_override_lat ?? null,
        pickupOverrideLng: a.pickup_override_lng ?? null,
        pickupLocationType: pickupType,
        pickupLocationId: a.pickup_location_id ?? null,
        pickupAdhocAddress: pickupAdhoc,
        pickupAdhocLat: a.pickup_adhoc_lat ?? a.pickup_override_lat ?? null,
        pickupAdhocLng: a.pickup_adhoc_lng ?? a.pickup_override_lng ?? null,
        dropoffLocationType: dropoffType,
        dropoffLocationId: a.dropoff_location_id ?? null,
        dropoffAdhocAddress: a.dropoff_adhoc_address ?? null,
        dropoffAdhocLat: a.dropoff_adhoc_lat ?? null,
        dropoffAdhocLng: a.dropoff_adhoc_lng ?? null,
        isExclusion: Boolean(a.is_exclusion) || a.priority === 'blocked',
        priority: resolveAvailabilityPriority({
          isExclusion: Boolean(a.is_exclusion),
          priority: a.priority ?? undefined,
        }),
        validFrom: a.valid_from ? String(a.valid_from).slice(0, 10) : null,
        validUntil: a.valid_until ? String(a.valid_until).slice(0, 10) : null,
        note: a.note,
      };
    });
  };

  app.get('/api/student/availabilities', { preHandler: studentGuard }, async (request) => {
    return { availabilities: await loadOwnAvailabilities(request.authUser!.id) };
  });

  app.put('/api/student/availabilities', { preHandler: studentGuard }, async (request, reply) => {
    const parsed = studentAvailabilityUpdateSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: 'Ungültige Zeitfensterdaten.' });
    }
    const studentId = request.authUser!.id;
    const schoolScopeId = request.authUser!.schoolId ?? request.authUser!.instructorId;

    if (request.authUser!.schoolId) {
      const policyRes = await getPool()
        .query<{ allow_student_preferred_slots?: boolean | null }>(
          'SELECT allow_student_preferred_slots FROM driving_schools WHERE id = $1 LIMIT 1',
          [request.authUser!.schoolId],
        )
        .catch(() => ({
          rows: [] as Array<{ allow_student_preferred_slots?: boolean | null }>,
        }));
      if (policyRes.rows[0]?.allow_student_preferred_slots === false) {
        return reply.code(403).send({
          error:
            'Die eigenständige Pflege von Wunsch-Zeitfenstern im Schüler-Portal wurde von Ihrer Fahrschule deaktiviert.',
        });
      }
    }

    for (const av of parsed.data.availabilities) {
      if (av.endTime <= av.startTime) {
        return reply.code(400).send({
          error: `Endzeit (${av.endTime}) muss nach Startzeit (${av.startTime}) liegen.`,
        });
      }
      if (!av.specificDate && !av.dayOfWeek) {
        return reply.code(400).send({
          error: 'Bitte Wochentag oder konkretes Datum angeben.',
        });
      }
      if (av.validFrom && av.validUntil && av.validUntil < av.validFrom) {
        return reply.code(400).send({
          error: 'Das Ablaufdatum des Zeitfensters darf nicht vor dem Startdatum liegen.',
        });
      }
    }

    const prevCoordsRes = await getPool()
      .query<{
        pickup_override_address: string | null;
        pickup_override_lat: number | null;
        pickup_override_lng: number | null;
        pickup_adhoc_address?: string | null;
        pickup_adhoc_lat?: number | null;
        pickup_adhoc_lng?: number | null;
        dropoff_adhoc_address?: string | null;
        dropoff_adhoc_lat?: number | null;
        dropoff_adhoc_lng?: number | null;
      }>(
        'SELECT * FROM student_availabilities WHERE student_id = $1',
        [studentId],
      )
      .catch(() => ({ rows: [] as Array<{
        pickup_override_address: string | null;
        pickup_override_lat: number | null;
        pickup_override_lng: number | null;
        pickup_adhoc_address?: string | null;
        pickup_adhoc_lat?: number | null;
        pickup_adhoc_lng?: number | null;
        dropoff_adhoc_address?: string | null;
        dropoff_adhoc_lat?: number | null;
        dropoff_adhoc_lng?: number | null;
      }> }));

    // Validate any referenced student saved location / branch / special location IDs
    const [ownLocations, schoolBranches, schoolSpecials] = await Promise.all([
      loadStudentSavedLocations(studentId).catch(() => []),
      schoolScopeId ? loadInstructorBranches(schoolScopeId).catch(() => []) : Promise.resolve([]),
      schoolScopeId ? loadSchoolSpecialLocations(schoolScopeId).catch(() => []) : Promise.resolve([]),
    ]);
    const ownLocIds = new Set(ownLocations.map((l) => l.id));
    const schoolBranchIds = new Set(schoolBranches.map((b) => b.id));
    const schoolSpecialIds = new Set(schoolSpecials.map((sp) => sp.id));

    for (const rawAv of parsed.data.availabilities) {
      const norm = normalizeIncomingAvailabilitySlot(rawAv);
      if (norm.pickupLocationType === 'student_location' && norm.pickupLocationId && ownLocIds.size > 0 && !ownLocIds.has(norm.pickupLocationId)) {
        return reply.code(400).send({ error: 'Ungültiger gespeicherter Abholort.' });
      }
      if (norm.pickupLocationType === 'branch' && norm.pickupLocationId && schoolBranchIds.size > 0 && !schoolBranchIds.has(norm.pickupLocationId)) {
        return reply.code(400).send({ error: 'Ungültige Filiale als Abholort.' });
      }
      if (norm.pickupLocationType === 'special_location' && norm.pickupLocationId && schoolSpecialIds.size > 0 && !schoolSpecialIds.has(norm.pickupLocationId)) {
        return reply.code(400).send({ error: 'Ungültiger Sonderort als Abholort.' });
      }
      if (norm.dropoffLocationType === 'student_location' && norm.dropoffLocationId && ownLocIds.size > 0 && !ownLocIds.has(norm.dropoffLocationId)) {
        return reply.code(400).send({ error: 'Ungültiger gespeicherter Zielort.' });
      }
      if (norm.dropoffLocationType === 'branch' && norm.dropoffLocationId && schoolBranchIds.size > 0 && !schoolBranchIds.has(norm.dropoffLocationId)) {
        return reply.code(400).send({ error: 'Ungültige Filiale als Zielort.' });
      }
      if (norm.dropoffLocationType === 'special_location' && norm.dropoffLocationId && schoolSpecialIds.size > 0 && !schoolSpecialIds.has(norm.dropoffLocationId)) {
        return reply.code(400).send({ error: 'Ungültiger Sonderort als Zielort.' });
      }
    }

    let geocodingMode: 'address' | 'postal_only' = 'address';
    if (request.authUser!.instructorId) {
      try {
        const rules = await loadInstructorWorkRules(request.authUser!.instructorId);
        geocodingMode = rules.routingSettings.geocodingMode;
      } catch {
        // keep default
      }
    }
    const adhocResolved = await resolveAvailabilityAdhocCoords({
      slots: parsed.data.availabilities,
      previousSlots: prevCoordsRes.rows.map((r) => ({
        pickupOverrideAddress: r.pickup_override_address,
        pickupOverrideLat: r.pickup_override_lat,
        pickupOverrideLng: r.pickup_override_lng,
        pickupAdhocAddress: r.pickup_adhoc_address ?? r.pickup_override_address,
        pickupAdhocLat: r.pickup_adhoc_lat ?? r.pickup_override_lat,
        pickupAdhocLng: r.pickup_adhoc_lng ?? r.pickup_override_lng,
        dropoffAdhocAddress: r.dropoff_adhoc_address ?? null,
        dropoffAdhocLat: r.dropoff_adhoc_lat ?? null,
        dropoffAdhocLng: r.dropoff_adhoc_lng ?? null,
      })),
      geocodingMode,
    });

    await withTransaction(async (client) => {
      await client.query('DELETE FROM student_availabilities WHERE student_id = $1', [
        studentId,
      ]);
      for (const [idx, av] of parsed.data.availabilities.entries()) {
        const norm = normalizeIncomingAvailabilitySlot(av);
        const pLat = adhocResolved.pickupCoords[idx]?.lat ?? null;
        const pLng = adhocResolved.pickupCoords[idx]?.lng ?? null;
        const dLat = adhocResolved.dropoffCoords[idx]?.lat ?? null;
        const dLng = adhocResolved.dropoffCoords[idx]?.lng ?? null;
        const effPriority = resolveAvailabilityPriority(av);
        const effIsExclusion = effPriority === 'blocked';
        const needsPriorityCols =
          effPriority !== 'available' || Boolean(av.validFrom) || Boolean(av.validUntil);
        const hasExtendedFields =
          Boolean(av.pickupLocationType) ||
          Boolean(av.dropoffLocationType) ||
          Boolean(av.pickupAdhocAddress) ||
          Boolean(av.dropoffAdhocAddress) ||
          av.pickupLocationId !== undefined ||
          av.dropoffLocationId !== undefined;

        const runLegacyInsert = async () => {
          if (!hasExtendedFields) {
            await client.query(
              `INSERT INTO student_availabilities (
                 student_id, day_of_week, specific_date, start_time, end_time,
                 pickup_override_address, is_exclusion, note,
                 pickup_override_lat, pickup_override_lng
               ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
              [
                studentId,
                av.specificDate ? null : av.dayOfWeek ?? null,
                av.specificDate ?? null,
                av.startTime,
                av.endTime,
                norm.legacyOverrideAddress,
                effIsExclusion,
                av.note?.trim() || null,
                pLat,
                pLng,
              ],
            );
          } else {
            await client.query(
              `INSERT INTO student_availabilities (
                 student_id, day_of_week, specific_date, start_time, end_time,
                 pickup_override_address, is_exclusion, note,
                 pickup_override_lat, pickup_override_lng,
                 pickup_location_type, pickup_location_id,
                 pickup_adhoc_address, pickup_adhoc_lat, pickup_adhoc_lng,
                 dropoff_location_type, dropoff_location_id,
                 dropoff_adhoc_address, dropoff_adhoc_lat, dropoff_adhoc_lng
               ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20)`,
              [
                studentId,
                av.specificDate ? null : av.dayOfWeek ?? null,
                av.specificDate ?? null,
                av.startTime,
                av.endTime,
                norm.legacyOverrideAddress,
                effIsExclusion,
                av.note?.trim() || null,
                pLat,
                pLng,
                norm.pickupLocationType,
                norm.pickupLocationId,
                norm.pickupAdhocAddress,
                pLat,
                pLng,
                norm.dropoffLocationType,
                norm.dropoffLocationId,
                norm.dropoffAdhocAddress,
                dLat,
                dLng,
              ],
            );
          }
        };

        if (!needsPriorityCols) {
          await runLegacyInsert();
        } else {
          let insertedExt = false;
          try {
            await client.query('SAVEPOINT sp_stu_avail_priority');
            try {
              await client.query(
                `INSERT INTO student_availabilities (
                   student_id, day_of_week, specific_date, start_time, end_time,
                   pickup_override_address, is_exclusion, note,
                   pickup_override_lat, pickup_override_lng,
                   pickup_location_type, pickup_location_id,
                   pickup_adhoc_address, pickup_adhoc_lat, pickup_adhoc_lng,
                   dropoff_location_type, dropoff_location_id,
                   dropoff_adhoc_address, dropoff_adhoc_lat, dropoff_adhoc_lng,
                   priority, valid_from, valid_until
                 ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23)`,
                [
                  studentId,
                  av.specificDate ? null : av.dayOfWeek ?? null,
                  av.specificDate ?? null,
                  av.startTime,
                  av.endTime,
                  norm.legacyOverrideAddress,
                  effIsExclusion,
                  av.note?.trim() || null,
                  pLat,
                  pLng,
                  norm.pickupLocationType,
                  norm.pickupLocationId,
                  norm.pickupAdhocAddress,
                  pLat,
                  pLng,
                  norm.dropoffLocationType,
                  norm.dropoffLocationId,
                  norm.dropoffAdhocAddress,
                  dLat,
                  dLng,
                  effPriority,
                  av.validFrom ?? null,
                  av.validUntil ?? null,
                ],
              );
              await client.query('RELEASE SAVEPOINT sp_stu_avail_priority');
              insertedExt = true;
            } catch {
              await client.query('ROLLBACK TO SAVEPOINT sp_stu_avail_priority').catch(() => {});
            }
          } catch {
            // Mock client
          }
          if (!insertedExt) {
            await runLegacyInsert();
          }
        }
      }
    });

    return reply.send({
      availabilities: await loadOwnAvailabilities(studentId),
      geocodingWarning: adhocResolved.geocodingWarning,
      geocodingFailedAddresses: adhocResolved.failedAddresses,
    });
  });

  app.get('/api/student/data-export', { preHandler: studentGuard }, async (request, reply) => {
    const studentId = request.authUser!.id;
    const pool = getPool();

    const res = await pool.query<{
      id: string;
      email: string | null;
      full_name: string;
      short_code: string | null;
      phone: string | null;
      home_street: string | null;
      home_postal_code: string | null;
      home_city: string | null;
      home_lat: number | null;
      home_lng: number | null;
      license_class: string;
      completed_lessons_count: number;
      completed_regular_units: number | null;
      completed_overland_units: number | null;
      completed_highway_units: number | null;
      completed_night_units: number | null;
      student_status: string;
      created_at: Date | string;
      updated_at: Date | string;
      instructor_name: string | null;
    }>(
      `SELECT u.id, u.email, u.full_name, u.short_code, u.phone,
              u.home_street, u.home_postal_code, u.home_city, u.home_lat, u.home_lng,
              u.license_class, u.completed_lessons_count,
              u.completed_regular_units, u.completed_overland_units,
              u.completed_highway_units, u.completed_night_units,
              u.student_status, u.created_at, u.updated_at,
              inst.full_name AS instructor_name
         FROM users u
         LEFT JOIN users inst ON inst.id = u.instructor_id
        WHERE u.id = $1 AND u.role = 'student'`,
      [studentId],
    );

    const row = res.rows[0];
    if (!row) {
      return reply.code(404).send({ error: 'Fahrschüler-Konto nicht gefunden.' });
    }

    const [availabilities, savedLocations, lessons, consentStatus] = await Promise.all([
      loadOwnAvailabilities(studentId),
      loadStudentSavedLocations(studentId).catch(() => []),
      loadStudentLessons(studentId),
      getUserConsentsAndStatus(
        studentId,
        'student',
        { fullName: row.full_name, email: row.email ?? '' },
        pool,
      ),
    ]);

    await recordSecurityAuditEvent({
      eventType: 'GDPR_DATA_EXPORTED',
      userId: studentId,
      email: row.email ?? undefined,
      ip: extractClientIp(request),
      details: { role: 'student', lessonCount: lessons.length },
    });

    return reply.send({
      formatVersion: '1.0',
      exportedAt: new Date().toISOString(),
      profile: {
        id: row.id,
        email: row.email,
        fullName: row.full_name,
        shortCode: row.short_code,
        phone: row.phone,
        homeStreet: row.home_street ?? '',
        homePostalCode: row.home_postal_code ?? '',
        homeCity: row.home_city ?? '',
        homeLat: row.home_lat ?? null,
        homeLng: row.home_lng ?? null,
        licenseClass: row.license_class,
        completedLessonsCount: row.completed_lessons_count,
        completedRegularUnits: row.completed_regular_units ?? 0,
        completedOverlandUnits: row.completed_overland_units ?? 0,
        completedHighwayUnits: row.completed_highway_units ?? 0,
        completedNightUnits: row.completed_night_units ?? 0,
        studentStatus: row.student_status,
        instructorName: row.instructor_name,
        createdAt: new Date(row.created_at).toISOString(),
        updatedAt: new Date(row.updated_at).toISOString(),
      },
      savedLocations,
      availabilities,
      lessons,
      consents: consentStatus.consents,
      currentLegalVersions: consentStatus.currentVersions,
    });
  });

  app.delete('/api/student/account', { preHandler: studentGuard }, async (request, reply) => {
    const deleteSchema = z.object({
      password: z.string().min(1).max(MAX_PASSWORD_LENGTH),
      confirmText: z.string().trim().optional(),
    });
    const parsed = deleteSchema.safeParse(request.body ?? {});
    if (!parsed.success) {
      return reply.code(400).send({ error: 'Bitte Passwort zur Bestätigung eingeben.' });
    }
    if (
      parsed.data.confirmText &&
      parsed.data.confirmText.toUpperCase() !== 'KONTO LÖSCHEN' &&
      parsed.data.confirmText.toUpperCase() !== 'DELETE'
    ) {
      return reply
        .code(400)
        .send({ error: 'Bestätigungstext stimmt nicht überein (erwartet: KONTO LÖSCHEN).' });
    }

    const studentId = request.authUser!.id;
    const pool = getPool();
    const userRes = await pool.query<{ id: string; email: string | null; password_hash: string | null }>(
      "SELECT id, email, password_hash FROM users WHERE id = $1 AND role = 'student'",
      [studentId],
    );
    const row = userRes.rows[0];
    if (!row || !row.password_hash) {
      return reply.code(404).send({ error: 'Fahrschüler-Konto nicht gefunden.' });
    }

    const validPassword = await verifyPassword(parsed.data.password, row.password_hash);
    if (!validPassword) {
      return reply.code(401).send({ error: 'Das eingegebene Passwort ist nicht korrekt.' });
    }

    await pool.query("DELETE FROM users WHERE id = $1 AND role = 'student'", [studentId]);

    await recordSecurityAuditEvent({
      eventType: 'ACCOUNT_SELF_DELETED',
      email: row.email ?? request.authUser!.email,
      ip: extractClientIp(request),
      details: { deletedStudentId: studentId, role: 'student' },
    });

    return reply.send({
      ok: true,
      message: 'Ihr Fahrschüler-Konto und alle zugehörigen Daten wurden unwiderruflich gelöscht.',
    });
  });
}
