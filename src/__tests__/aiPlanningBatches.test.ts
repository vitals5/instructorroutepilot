import { describe, expect, it } from 'vitest';
import {
  AI_PLAN_BATCH_STATUS_LABELS,
  computeRollbackSelectionSummary,
  findLatestRevertibleBatch,
  formatBatchPeriodLabel,
} from '../domain/aiPlanningBatches';
import type { AiPlanRollbackPreviewDto, AiPlanningBatchDto } from '../types/api';

function makeBatch(overrides: Partial<AiPlanningBatchDto> = {}): AiPlanningBatchDto {
  return {
    id: 'batch-1',
    schoolId: 'school-1',
    targetInstructorId: 'inst-1',
    targetInstructorName: 'Max Fahrlehrer',
    createdByUserId: 'inst-1',
    createdByName: 'Max Fahrlehrer',
    periodStart: '2026-12-14',
    periodEnd: '2026-12-18',
    generatedRidesCount: 10,
    revertedRidesCount: 0,
    remainingRidesCount: 10,
    removableDefaultCount: 8,
    protectedCount: 2,
    promptVersionNumber: 3,
    usedModel: 'google/gemini-2.5-pro',
    status: 'active',
    revertedAt: null,
    revertedByUserId: null,
    revertedByName: null,
    createdAt: '2026-12-06T12:00:00Z',
    ...overrides,
  };
}

describe('aiPlanningBatches frontend helpers', () => {
  it('picks the latest active or partially reverted batch respecting instructor vs school-wide scope', () => {
    const batches: AiPlanningBatchDto[] = [
      makeBatch({ id: 'b-reverted', status: 'reverted', remainingRidesCount: 0 }),
      makeBatch({ id: 'b-inst2', targetInstructorId: 'inst-2', remainingRidesCount: 5 }),
      makeBatch({ id: 'b-inst1', targetInstructorId: 'inst-1', remainingRidesCount: 4 }),
    ];

    expect(findLatestRevertibleBatch(batches, 'inst-1', false)?.id).toBe('b-inst1');
    expect(findLatestRevertibleBatch(batches, 'inst-1', true)?.id).toBe('b-inst2');
    expect(findLatestRevertibleBatch([], 'inst-1', true)).toBeNull();
  });

  it('computes default and override rollback selection counts accurately', () => {
    const preview: AiPlanRollbackPreviewDto = {
      batch: makeBatch(),
      todayIso: '2026-12-06',
      counts: {
        totalRemaining: 10,
        removableDefaultCount: 6,
        softProtectedCount: 2,
        hardProtectedCount: 2,
        totalProtectedDefaultCount: 4,
        pendingNotificationsDefaultCount: 5,
        pendingNotificationsWithOverrideCount: 7,
        alreadyNotifiedDefaultCount: 1,
        alreadyNotifiedWithOverrideCount: 3,
      },
      removableDefaultRides: [],
      softProtectedRides: [],
      hardProtectedRides: [],
    };

    expect(computeRollbackSelectionSummary(preview, false)).toEqual({
      willRemoveCount: 6,
      willKeepCount: 4,
      cancelledPendingNotifications: 5,
      potentiallyNotifiedCount: 1,
    });

    expect(computeRollbackSelectionSummary(preview, true)).toEqual({
      willRemoveCount: 8,
      willKeepCount: 2,
      cancelledPendingNotifications: 7,
      potentiallyNotifiedCount: 3,
    });
  });

  it('formats single-day and multi-day batch period labels & exposes status labels', () => {
    expect(formatBatchPeriodLabel('2026-12-14', '2026-12-18')).toBe('14.12.2026 – 18.12.2026');
    expect(formatBatchPeriodLabel('2026-12-14', '2026-12-14')).toBe('14.12.2026');
    expect(AI_PLAN_BATCH_STATUS_LABELS.partially_reverted).toBe('Teilweise rückgängig');
  });
});
