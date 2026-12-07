import type pg from 'pg';
import { getPool } from '../db.js';
import type {
  CopyPrevWeekTimeBlocksDraftDto,
  LessonStatus,
  RideCategory,
  ScheduleTimeBlockCategory,
  ScheduleTimeBlockConflictRideDto,
  ScheduleTimeBlockDto,
} from '../types.js';
import {
  addDays,
  minutesToTime,
  normalizePgTime,
  rangesOverlap,
  timeToMinutes,
} from './dateUtils.js';
import { formatAddress } from './distance.js';

export const SCHEDULE_TIME_BLOCK_CATEGORY_LABELS: Record<ScheduleTimeBlockCategory, string> = {
  theory_class: 'Theorieunterricht',
  team_meeting: 'Dienstbesprechung / Team',
  admin_office: 'Büro / Verwaltung / Pflege',
  absence_sick: 'Krankheit / Ausfall',
  other: 'Sonstiger Blocker',
};

export function computeEffectiveBlockWindow(block: {
  startTime: string;
  endTime: string;
  bufferBeforeMin?: number | null;
  bufferAfterMin?: number | null;
}): {
  coreStartMin: number;
  coreEndMin: number;
  effStartMin: number;
  effEndMin: number;
  effectiveStartTime: string;
  effectiveEndTime: string;
  durationMin: number;
} {
  const coreStartMin = timeToMinutes(block.startTime);
  const coreEndMin = timeToMinutes(block.endTime);
  const before = Math.max(0, Math.round(block.bufferBeforeMin ?? 0));
  const after = Math.max(0, Math.round(block.bufferAfterMin ?? 0));
  const effStartMin = Math.max(0, coreStartMin - before);
  const effEndMin = Math.min(23 * 60 + 59, coreEndMin + after);
  return {
    coreStartMin,
    coreEndMin,
    effStartMin,
    effEndMin,
    effectiveStartTime: minutesToTime(effStartMin),
    effectiveEndTime: minutesToTime(effEndMin),
    durationMin: Math.max(0, coreEndMin - coreStartMin),
  };
}

export function doesScheduleTimeBlockApplyToInstructor(
  block: Pick<ScheduleTimeBlockDto, 'instructorId'>,
  instructorId: string | null | undefined,
): boolean {
  if (!block.instructorId) return true;
  if (!instructorId) return false;
  return block.instructorId === instructorId;
}

interface RawTimeBlockRow {
  id: string;
  school_id: string;
  instructor_id: string | null;
  instructor_name: string | null;
  branch_id: string | null;
  branch_name: string | null;
  branch_street: string | null;
  branch_postal_code: string | null;
  branch_city: string | null;
  branch_lat: number | null;
  branch_lng: number | null;
  block_category: ScheduleTimeBlockCategory;
  title: string;
  block_date: string | Date;
  start_time: string;
  end_time: string;
  buffer_before_min: number;
  buffer_after_min: number;
  created_by_user_id: string | null;
  created_by_name: string | null;
  created_at: string | Date;
}

function mapRawRowToDto(r: RawTimeBlockRow): ScheduleTimeBlockDto {
  const startTime = normalizePgTime(String(r.start_time));
  const endTime = normalizePgTime(String(r.end_time));
  const bufferBeforeMin = Number(r.buffer_before_min ?? 0);
  const bufferAfterMin = Number(r.buffer_after_min ?? 0);
  const win = computeEffectiveBlockWindow({
    startTime,
    endTime,
    bufferBeforeMin,
    bufferAfterMin,
  });
  const blockDate =
    r.block_date instanceof Date
      ? r.block_date.toISOString().slice(0, 10)
      : String(r.block_date).slice(0, 10);

  const branchAddress =
    r.branch_street || r.branch_postal_code || r.branch_city
      ? formatAddress({
          street: r.branch_street ?? '',
          postalCode: r.branch_postal_code ?? '',
          city: r.branch_city ?? '',
        })
      : null;

  return {
    id: r.id,
    schoolId: r.school_id,
    instructorId: r.instructor_id ?? null,
    instructorName: r.instructor_name ?? null,
    branchId: r.branch_id ?? null,
    branchName: r.branch_name ?? null,
    branchAddress,
    branchLat: r.branch_lat ?? null,
    branchLng: r.branch_lng ?? null,
    blockCategory: r.block_category,
    title: r.title,
    blockDate,
    startTime,
    endTime,
    bufferBeforeMin,
    bufferAfterMin,
    effectiveStartTime: win.effectiveStartTime,
    effectiveEndTime: win.effectiveEndTime,
    durationMin: win.durationMin,
    createdByUserId: r.created_by_user_id ?? null,
    createdByName: r.created_by_name ?? null,
    createdAt: new Date(r.created_at).toISOString(),
  };
}

export async function loadSchoolScheduleTimeBlocks(
  schoolId: string,
  options?: {
    fromDate?: string;
    toDate?: string;
    instructorId?: string | null;
    includeSchoolWide?: boolean;
    db?: pg.Pool | pg.PoolClient;
  },
): Promise<ScheduleTimeBlockDto[]> {
  const db = options?.db ?? getPool();
  const fromDate = options?.fromDate?.trim() || null;
  const toDate = options?.toDate?.trim() || null;
  const instructorId = options?.instructorId?.trim() || null;
  const includeSchoolWide = options?.includeSchoolWide ?? true;

  const res = await db.query<RawTimeBlockRow>(
    `SELECT stb.id,
            stb.school_id,
            stb.instructor_id,
            inst.full_name AS instructor_name,
            stb.branch_id,
            b.name AS branch_name,
            b.street AS branch_street,
            b.postal_code AS branch_postal_code,
            b.city AS branch_city,
            b.lat AS branch_lat,
            b.lng AS branch_lng,
            stb.block_category,
            stb.title,
            to_char(stb.block_date, 'YYYY-MM-DD') AS block_date,
            stb.start_time,
            stb.end_time,
            stb.buffer_before_min,
            stb.buffer_after_min,
            stb.created_by_user_id,
            creator.full_name AS created_by_name,
            stb.created_at
       FROM schedule_time_blocks stb
       LEFT JOIN users inst ON inst.id = stb.instructor_id
       LEFT JOIN branches b ON b.id = stb.branch_id
       LEFT JOIN users creator ON creator.id = stb.created_by_user_id
      WHERE stb.school_id = $1
        AND ($2::date IS NULL OR stb.block_date >= $2::date)
        AND ($3::date IS NULL OR stb.block_date <= $3::date)
        AND (
          $4::uuid IS NULL
          OR stb.instructor_id = $4::uuid
          OR ($5::boolean = TRUE AND stb.instructor_id IS NULL)
        )
      ORDER BY stb.block_date ASC, stb.start_time ASC, stb.created_at ASC`,
    [schoolId, fromDate, toDate, instructorId, includeSchoolWide],
  );

  return res.rows.map(mapRawRowToDto);
}

export async function findRidesConflictingWithScheduleTimeBlock(params: {
  schoolId: string;
  instructorId: string | null;
  blockDate: string;
  startTime: string;
  endTime: string;
  bufferBeforeMin?: number;
  bufferAfterMin?: number;
  db?: pg.Pool | pg.PoolClient;
}): Promise<ScheduleTimeBlockConflictRideDto[]> {
  const db = params.db ?? getPool();
  const win = computeEffectiveBlockWindow(params);

  const res = await db.query<{
    id: string;
    lesson_date: string | Date;
    start_time: string;
    end_time: string;
    student_id: string;
    student_name: string | null;
    instructor_id: string;
    instructor_name: string | null;
    vehicle_code: string | null;
    category: RideCategory | null;
    status: LessonStatus;
  }>(
    `SELECT r.id,
            to_char(r.lesson_date, 'YYYY-MM-DD') AS lesson_date,
            r.start_time,
            r.end_time,
            r.student_id,
            stu.full_name AS student_name,
            r.instructor_id,
            inst.full_name AS instructor_name,
            v.code AS vehicle_code,
            r.category,
            r.status
       FROM planned_rides r
       LEFT JOIN users stu ON stu.id = r.student_id
       LEFT JOIN users inst ON inst.id = r.instructor_id
       LEFT JOIN vehicles v ON v.id = r.vehicle_id
      WHERE (r.school_id = $1 OR (r.school_id IS NULL AND r.instructor_id = $1))
        AND r.lesson_date = $2::date
        AND r.status NOT IN ('cancelled', 'cancelled_by_student', 'cancelled_by_school', 'cancelled_billable', 'cancelled_free', 'no_show')
        AND ($3::uuid IS NULL OR r.instructor_id = $3::uuid)
      ORDER BY r.start_time ASC`,
    [params.schoolId, params.blockDate, params.instructorId],
  );

  const conflicts: ScheduleTimeBlockConflictRideDto[] = [];
  for (const r of res.rows) {
    const rStartStr = normalizePgTime(String(r.start_time));
    const rEndStr = normalizePgTime(String(r.end_time));
    const rStart = timeToMinutes(rStartStr);
    const rEnd = timeToMinutes(rEndStr);
    if (!rangesOverlap(rStart, rEnd, win.effStartMin, win.effEndMin)) {
      continue;
    }
    const coreOverlap = rangesOverlap(rStart, rEnd, win.coreStartMin, win.coreEndMin);
    conflicts.push({
      rideId: r.id,
      date: String(r.lesson_date).slice(0, 10),
      startTime: rStartStr,
      endTime: rEndStr,
      studentId: r.student_id,
      studentName: r.student_name?.trim() || 'Fahrschüler',
      instructorId: r.instructor_id,
      instructorName: r.instructor_name?.trim() || 'Fahrlehrer',
      vehicleCode: r.vehicle_code?.trim() || 'Fahrzeug',
      category: r.category ?? 'regular',
      status: r.status,
      overlapType: coreOverlap ? 'core' : 'buffer',
    });
  }

  return conflicts;
}

function makeDuplicateKey(item: {
  instructorId: string | null;
  blockDate: string;
  startTime: string;
  endTime: string;
  title: string;
}): string {
  return `${item.instructorId ?? 'ALL'}|${item.blockDate}|${normalizePgTime(item.startTime)}|${normalizePgTime(
    item.endTime,
  )}|${item.title.trim().toLowerCase()}`;
}

export function buildPrevWeekCopyDrafts(
  prevBlocks: ScheduleTimeBlockDto[],
  targetRangeStart: string,
  targetRangeEnd: string,
  existingTargetBlocks: ScheduleTimeBlockDto[],
): {
  draftBlocks: CopyPrevWeekTimeBlocksDraftDto[];
  skippedDuplicates: number;
} {
  const existingKeys = new Set(
    existingTargetBlocks.map((b) =>
      makeDuplicateKey({
        instructorId: b.instructorId,
        blockDate: b.blockDate,
        startTime: b.startTime,
        endTime: b.endTime,
        title: b.title,
      }),
    ),
  );

  const seenDraftKeys = new Set<string>();
  const draftBlocks: CopyPrevWeekTimeBlocksDraftDto[] = [];
  let skippedDuplicates = 0;

  for (const prev of prevBlocks) {
    const targetDate = addDays(prev.blockDate, 7);
    if (targetDate < targetRangeStart || targetDate > targetRangeEnd) {
      continue;
    }
    const key = makeDuplicateKey({
      instructorId: prev.instructorId,
      blockDate: targetDate,
      startTime: prev.startTime,
      endTime: prev.endTime,
      title: prev.title,
    });
    const duplicateInTargetRange = existingKeys.has(key) || seenDraftKeys.has(key);
    if (duplicateInTargetRange) {
      skippedDuplicates += 1;
    } else {
      seenDraftKeys.add(key);
    }

    const win = computeEffectiveBlockWindow(prev);
    draftBlocks.push({
      sourceBlockId: prev.id,
      sourceDate: prev.blockDate,
      targetDate,
      instructorId: prev.instructorId,
      instructorName: prev.instructorName ?? null,
      branchId: prev.branchId,
      branchName: prev.branchName ?? null,
      blockCategory: prev.blockCategory,
      title: prev.title,
      startTime: prev.startTime,
      endTime: prev.endTime,
      bufferBeforeMin: prev.bufferBeforeMin,
      bufferAfterMin: prev.bufferAfterMin,
      effectiveStartTime: win.effectiveStartTime,
      effectiveEndTime: win.effectiveEndTime,
      duplicateInTargetRange,
    });
  }

  return { draftBlocks, skippedDuplicates };
}
