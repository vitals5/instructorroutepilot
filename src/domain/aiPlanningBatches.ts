import { formatDateDe } from './dateUtils';
import type {
  AiPlanRollbackPreviewDto,
  AiPlanningBatchDto,
  AiPlanningBatchStatus,
} from '../types/api';

export const AI_PLAN_BATCH_STATUS_LABELS: Record<AiPlanningBatchStatus, string> = {
  active: 'Aktiv',
  partially_reverted: 'Teilweise rückgängig',
  reverted: 'Vollständig rückgängig',
};

export const AI_PLAN_BATCH_STATUS_BADGE_CLASSES: Record<AiPlanningBatchStatus, string> = {
  active: 'border-emerald-200 bg-emerald-50 text-emerald-900',
  partially_reverted: 'border-amber-200 bg-amber-50 text-amber-900',
  reverted: 'border-slate-200 bg-slate-100 text-slate-600',
};

export function findLatestRevertibleBatch(
  batches: AiPlanningBatchDto[] | undefined,
  instructorId: string | null | undefined,
  canViewSchoolWide: boolean,
): AiPlanningBatchDto | null {
  if (!batches || batches.length === 0) return null;
  const scoped = canViewSchoolWide
    ? batches
    : batches.filter((b) => !instructorId || b.targetInstructorId === instructorId);
  return (
    scoped.find((b) => b.status !== 'reverted' && b.remainingRidesCount > 0) ?? null
  );
}

export function formatBatchPeriodLabel(periodStart: string, periodEnd: string): string {
  if (!periodStart && !periodEnd) return 'Zeitraum unbekannt';
  if (!periodEnd || periodStart === periodEnd) {
    return formatDateDe(periodStart);
  }
  return `${formatDateDe(periodStart)} – ${formatDateDe(periodEnd)}`;
}

export function computeRollbackSelectionSummary(
  preview: AiPlanRollbackPreviewDto,
  includeModifiedAndLocked: boolean,
): {
  willRemoveCount: number;
  willKeepCount: number;
  cancelledPendingNotifications: number;
  potentiallyNotifiedCount: number;
} {
  const willRemoveCount = includeModifiedAndLocked
    ? preview.counts.removableDefaultCount + preview.counts.softProtectedCount
    : preview.counts.removableDefaultCount;
  const willKeepCount = Math.max(0, preview.counts.totalRemaining - willRemoveCount);
  const cancelledPendingNotifications = includeModifiedAndLocked
    ? preview.counts.pendingNotificationsWithOverrideCount
    : preview.counts.pendingNotificationsDefaultCount;
  const potentiallyNotifiedCount = includeModifiedAndLocked
    ? preview.counts.alreadyNotifiedWithOverrideCount
    : preview.counts.alreadyNotifiedDefaultCount;

  return {
    willRemoveCount,
    willKeepCount,
    cancelledPendingNotifications,
    potentiallyNotifiedCount,
  };
}
