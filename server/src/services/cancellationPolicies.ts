import type pg from 'pg';
import { getPool } from '../db.js';
import type { CancellationPolicyDto, LicenseClass } from '../types.js';
import {
  berlinLocalToUtcDate,
  getWeekdayNumber,
  normalizePgTime,
} from './dateUtils.js';

export type QueryRunner = Pick<pg.Pool, 'query'>;

export const DEFAULT_CANCELLATION_POLICY: CancellationPolicyDto = {
  freeCancellationHours: 24,
  weekendFreeCancellationHours: null,
  cancellationClassOverrides: {},
  billableOnLateCancel: true,
  autoTriggerStandbyRadar: true,
  standbyRadarTriggerHours: 72,
  cancellationFeeNotice: null,
  allowStudentSlotRequests: true,
};

export function normalizeCancellationPolicy(
  raw?: Partial<CancellationPolicyDto> | null,
): CancellationPolicyDto {
  const overrides: Partial<Record<LicenseClass, number>> = {};
  if (raw?.cancellationClassOverrides && typeof raw.cancellationClassOverrides === 'object') {
    for (const [k, v] of Object.entries(raw.cancellationClassOverrides)) {
      if (typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 168) {
        overrides[k as LicenseClass] = Math.round(v);
      }
    }
  }
  return {
    freeCancellationHours:
      raw?.freeCancellationHours !== undefined && Number.isFinite(Number(raw.freeCancellationHours))
        ? Math.max(0, Math.min(168, Math.round(Number(raw.freeCancellationHours))))
        : DEFAULT_CANCELLATION_POLICY.freeCancellationHours,
    weekendFreeCancellationHours:
      raw?.weekendFreeCancellationHours !== undefined &&
      raw?.weekendFreeCancellationHours !== null &&
      Number.isFinite(Number(raw.weekendFreeCancellationHours))
        ? Math.max(0, Math.min(168, Math.round(Number(raw.weekendFreeCancellationHours))))
        : null,
    cancellationClassOverrides: overrides,
    billableOnLateCancel:
      typeof raw?.billableOnLateCancel === 'boolean'
        ? raw.billableOnLateCancel
        : DEFAULT_CANCELLATION_POLICY.billableOnLateCancel,
    autoTriggerStandbyRadar:
      typeof raw?.autoTriggerStandbyRadar === 'boolean'
        ? raw.autoTriggerStandbyRadar
        : DEFAULT_CANCELLATION_POLICY.autoTriggerStandbyRadar,
    standbyRadarTriggerHours:
      raw?.standbyRadarTriggerHours !== undefined &&
      Number.isFinite(Number(raw.standbyRadarTriggerHours))
        ? Math.max(1, Math.min(336, Math.round(Number(raw.standbyRadarTriggerHours))))
        : DEFAULT_CANCELLATION_POLICY.standbyRadarTriggerHours,
    cancellationFeeNotice:
      typeof raw?.cancellationFeeNotice === 'string' && raw.cancellationFeeNotice.trim()
        ? raw.cancellationFeeNotice.trim().slice(0, 600)
        : null,
    allowStudentSlotRequests:
      typeof raw?.allowStudentSlotRequests === 'boolean'
        ? raw.allowStudentSlotRequests
        : DEFAULT_CANCELLATION_POLICY.allowStudentSlotRequests,
  };
}

export interface CancellationPolicyEvaluation {
  effectiveFreeCancellationHours: number;
  hoursUntilStart: number;
  deadlineIso: string;
  isLateCancellation: boolean;
  isBillable: boolean;
  withinStandbyRadarWindow: boolean;
  effectiveRuleLabel: string;
  billableReason: string | null;
}

export function evaluateCancellationPolicy(params: {
  lessonDateIso: string;
  startTime: string;
  policy?: Partial<CancellationPolicyDto> | null;
  studentLicenseClass?: LicenseClass | null;
  studentCustomFreeCancellationHours?: number | null;
  instructorMinCancelNoticeHours?: number | null;
  now?: Date;
}): CancellationPolicyEvaluation {
  const policy = normalizeCancellationPolicy(params.policy);
  const weekday = getWeekdayNumber(params.lessonDateIso);
  const isWeekend = weekday === 6 || weekday === 7;

  let effectiveFreeCancellationHours =
    params.policy?.freeCancellationHours !== undefined
      ? policy.freeCancellationHours
      : (params.instructorMinCancelNoticeHours ?? policy.freeCancellationHours);
  let effectiveRuleLabel = `Standard-Frist (${effectiveFreeCancellationHours} Std.)`;

  if (
    params.studentCustomFreeCancellationHours !== undefined &&
    params.studentCustomFreeCancellationHours !== null &&
    Number.isFinite(Number(params.studentCustomFreeCancellationHours))
  ) {
    effectiveFreeCancellationHours = Math.max(
      0,
      Math.min(168, Math.round(Number(params.studentCustomFreeCancellationHours))),
    );
    effectiveRuleLabel = `Individuelle Schüler-Frist (${effectiveFreeCancellationHours} Std.)`;
  } else if (
    params.studentLicenseClass &&
    policy.cancellationClassOverrides[params.studentLicenseClass] !== undefined
  ) {
    effectiveFreeCancellationHours = policy.cancellationClassOverrides[params.studentLicenseClass]!;
    effectiveRuleLabel = `Klassen-Frist Klasse ${params.studentLicenseClass} (${effectiveFreeCancellationHours} Std.)`;
  } else if (isWeekend && policy.weekendFreeCancellationHours !== null) {
    effectiveFreeCancellationHours = policy.weekendFreeCancellationHours;
    effectiveRuleLabel = `Wochenend-Frist (${effectiveFreeCancellationHours} Std.)`;
  }

  const lessonStartUtc = berlinLocalToUtcDate(
    params.lessonDateIso,
    normalizePgTime(params.startTime),
  );
  const now = params.now ?? new Date();
  const lessonMs = lessonStartUtc ? lessonStartUtc.getTime() : now.getTime();
  const deadlineMs = lessonMs - effectiveFreeCancellationHours * 3600_000;
  const hoursUntilStart = (lessonMs - now.getTime()) / 3600_000;
  const isLateCancellation =
    effectiveFreeCancellationHours > 0 ? now.getTime() > deadlineMs : false;
  const isBillable = isLateCancellation && policy.billableOnLateCancel;
  const withinStandbyRadarWindow =
    hoursUntilStart > 0 && hoursUntilStart <= policy.standbyRadarTriggerHours;

  const billableReason = isBillable
    ? `Kurzfristige Absage (${Math.max(0, Math.round(hoursUntilStart * 10) / 10)} Std. vor Beginn; Frist: ${effectiveFreeCancellationHours} Std. · ${effectiveRuleLabel})`
    : null;

  return {
    effectiveFreeCancellationHours,
    hoursUntilStart,
    deadlineIso: new Date(deadlineMs).toISOString(),
    isLateCancellation,
    isBillable,
    withinStandbyRadarWindow,
    effectiveRuleLabel,
    billableReason,
  };
}

export async function loadSchoolCancellationPolicy(
  schoolId: string,
  db: QueryRunner = getPool(),
): Promise<{ policy: CancellationPolicyDto; hasMigration041: boolean }> {
  try {
    const res = await db.query<{
      free_cancellation_hours?: number | null;
      weekend_free_cancellation_hours?: number | null;
      cancellation_class_overrides?: unknown;
      billable_on_late_cancel?: boolean | null;
      auto_trigger_standby_radar?: boolean | null;
      standby_radar_trigger_hours?: number | null;
      cancellation_fee_notice?: string | null;
      allow_student_slot_requests?: boolean | null;
    }>(
      `SELECT free_cancellation_hours,
              weekend_free_cancellation_hours,
              cancellation_class_overrides,
              billable_on_late_cancel,
              auto_trigger_standby_radar,
              standby_radar_trigger_hours,
              cancellation_fee_notice,
              allow_student_slot_requests
         FROM driving_schools
        WHERE id = $1
        LIMIT 1`,
      [schoolId],
    );
    const row = res.rows[0];
    if (!row || row.free_cancellation_hours === undefined || row.free_cancellation_hours === null) {
      return {
        policy: {
          ...DEFAULT_CANCELLATION_POLICY,
          billableOnLateCancel: false,
          autoTriggerStandbyRadar: false,
        },
        hasMigration041: false,
      };
    }

    const rawOverrides =
      row.cancellation_class_overrides && typeof row.cancellation_class_overrides === 'object'
        ? (row.cancellation_class_overrides as Record<string, unknown>)
        : {};
    const parsedOverrides: Partial<Record<LicenseClass, number>> = {};
    for (const [k, v] of Object.entries(rawOverrides)) {
      if (typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 168) {
        parsedOverrides[k as LicenseClass] = Math.round(v);
      }
    }

    return {
      hasMigration041: true,
      policy: normalizeCancellationPolicy({
        freeCancellationHours: Number(row.free_cancellation_hours),
        weekendFreeCancellationHours:
          row.weekend_free_cancellation_hours != null
            ? Number(row.weekend_free_cancellation_hours)
            : null,
        cancellationClassOverrides: parsedOverrides,
        billableOnLateCancel: row.billable_on_late_cancel !== false,
        autoTriggerStandbyRadar: row.auto_trigger_standby_radar !== false,
        standbyRadarTriggerHours:
          row.standby_radar_trigger_hours != null
            ? Number(row.standby_radar_trigger_hours)
            : 72,
        cancellationFeeNotice: row.cancellation_fee_notice ?? null,
        allowStudentSlotRequests: row.allow_student_slot_requests !== false,
      }),
    };
  } catch {
    return {
      policy: {
        ...DEFAULT_CANCELLATION_POLICY,
        billableOnLateCancel: false,
        autoTriggerStandbyRadar: false,
      },
      hasMigration041: false,
    };
  }
}
