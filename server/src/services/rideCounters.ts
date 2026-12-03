import type pg from 'pg';
import type { LessonStatus, PlannableRideCategory, RideCategory } from '../types.js';

export type CountableRideCategory = PlannableRideCategory;

export interface CounterDeltaResult {
  nextCountedUnits: number;
  nextCountedCategory: CountableRideCategory | null;
  rollbackCategory: CountableRideCategory | null;
  rollbackUnits: number;
  applyCategory: CountableRideCategory | null;
  applyUnits: number;
  deltasByCategory: Record<CountableRideCategory, number>;
}

const CATEGORY_TO_COLUMN: Record<CountableRideCategory, string> = {
  regular: 'completed_regular_units',
  overland: 'completed_overland_units',
  highway: 'completed_highway_units',
  night: 'completed_night_units',
  special_class: 'completed_special_units',
};

export function normalizeRideCategory(raw: string | null | undefined): RideCategory {
  if (
    raw === 'regular' ||
    raw === 'overland' ||
    raw === 'highway' ||
    raw === 'night' ||
    raw === 'special_class' ||
    raw === 'practical_exam'
  ) {
    return raw;
  }
  return 'regular';
}

export function computeCounterDelta(
  prev: { countedUnits: number; countedCategory: RideCategory | null },
  next: { status: LessonStatus; category: RideCategory; units: number },
): CounterDeltaResult {
  const rollbackUnits = Math.max(0, Math.round(prev.countedUnits || 0));
  const rollbackCategory: CountableRideCategory | null =
    rollbackUnits > 0 && prev.countedCategory && prev.countedCategory !== 'practical_exam'
      ? prev.countedCategory
      : null;

  const isNonCountableExam = next.category === 'practical_exam';
  const nextCountedUnits =
    next.status === 'completed' && !isNonCountableExam
      ? Math.max(1, Math.round(next.units || 1))
      : 0;
  const nextCountedCategory: CountableRideCategory | null =
    nextCountedUnits > 0 && next.category !== 'practical_exam' ? next.category : null;

  const deltasByCategory: Record<CountableRideCategory, number> = {
    regular: 0,
    overland: 0,
    highway: 0,
    night: 0,
    special_class: 0,
  };
  if (rollbackCategory) {
    deltasByCategory[rollbackCategory] -= rollbackUnits;
  }
  if (nextCountedCategory) {
    deltasByCategory[nextCountedCategory] += nextCountedUnits;
  }

  return {
    nextCountedUnits,
    nextCountedCategory,
    rollbackCategory,
    rollbackUnits,
    applyCategory: nextCountedCategory,
    applyUnits: nextCountedUnits,
    deltasByCategory,
  };
}

async function adjustUserCounterColumn(
  client: pg.PoolClient,
  studentId: string,
  category: CountableRideCategory,
  delta: number,
): Promise<void> {
  if (delta === 0) return;
  const col = CATEGORY_TO_COLUMN[category];
  if (category === 'regular') {
    if (delta > 0) {
      await client.query(
        `UPDATE users
         SET completed_regular_units = GREATEST(0, completed_regular_units + $1),
             completed_lessons_count = GREATEST(0, completed_regular_units + $1),
             estimated_remaining_regular_units = GREATEST(0, estimated_remaining_regular_units - $1),
             updated_at = NOW()
         WHERE id = $2 AND role = 'student'`,
        [delta, studentId],
      );
    } else {
      await client.query(
        `UPDATE users
         SET completed_regular_units = GREATEST(0, completed_regular_units + $1),
             completed_lessons_count = GREATEST(0, completed_regular_units + $1),
             updated_at = NOW()
         WHERE id = $2 AND role = 'student'`,
        [delta, studentId],
      );
    }
  } else {
    await client.query(
      `UPDATE users
       SET ${col} = GREATEST(0, ${col} + $1),
           updated_at = NOW()
       WHERE id = $2 AND role = 'student'`,
      [delta, studentId],
    );
  }
}

/**
 * Synchronizes completed lesson unit counters on the student (`users`) and tracking
 * fields (`counted_units`, `counted_category`) on `planned_rides`.
 */
export async function syncRideCompletionCounters(
  client: pg.PoolClient,
  params: {
    rideId: string | null;
    prevStudentId: string | null;
    prevCountedUnits: number;
    prevCountedCategory: RideCategory | null;
    nextStudentId: string | null;
    nextStatus: LessonStatus;
    nextCategory: RideCategory;
    nextUnits: number;
    rideDeleted?: boolean;
  },
): Promise<void> {
  const effectiveStatus: LessonStatus = params.rideDeleted ? 'cancelled' : params.nextStatus;
  const delta = computeCounterDelta(
    {
      countedUnits: params.prevCountedUnits,
      countedCategory: params.prevCountedCategory,
    },
    {
      status: effectiveStatus,
      category: params.nextCategory,
      units: params.nextUnits,
    },
  );

  if (
    params.prevStudentId &&
    params.nextStudentId &&
    params.prevStudentId === params.nextStudentId
  ) {
    for (const cat of Object.keys(delta.deltasByCategory) as CountableRideCategory[]) {
      const d = delta.deltasByCategory[cat];
      if (d !== 0) {
        await adjustUserCounterColumn(client, params.nextStudentId, cat, d);
      }
    }
  } else {
    if (params.prevStudentId && delta.rollbackCategory && delta.rollbackUnits > 0) {
      await adjustUserCounterColumn(
        client,
        params.prevStudentId,
        delta.rollbackCategory,
        -delta.rollbackUnits,
      );
    }
    if (params.nextStudentId && delta.applyCategory && delta.applyUnits > 0) {
      await adjustUserCounterColumn(
        client,
        params.nextStudentId,
        delta.applyCategory,
        delta.applyUnits,
      );
    }
  }

  if (params.rideId && !params.rideDeleted) {
    await client.query(
      `UPDATE planned_rides
       SET counted_units = $1, counted_category = $2
       WHERE id = $3`,
      [delta.nextCountedUnits, delta.nextCountedCategory, params.rideId],
    );
  }
}
