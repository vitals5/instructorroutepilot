import { getWeekdayNumber } from './dateUtils';
import type { CancellationPolicyDto, LicenseClass } from '../types/api';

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

  const hhmm = params.startTime.trim().slice(0, 5);
  const lessonStart = new Date(`${params.lessonDateIso.trim().slice(0, 10)}T${hhmm}:00`);
  const now = params.now ?? new Date();
  const lessonMs = Number.isNaN(lessonStart.getTime()) ? now.getTime() : lessonStart.getTime();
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
