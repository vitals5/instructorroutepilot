import { minutesToTime, timeToMinutes } from './dateUtils';
import { isRideActiveStatus } from './trainingRules';
import type {
  PlannedRideDto,
  ScheduleTimeBlockCategory,
  ScheduleTimeBlockConflictRideDto,
  ScheduleTimeBlockDto,
  StudentDto,
} from '../types/api';

export const SCHEDULE_TIME_BLOCK_CATEGORY_LABELS: Record<ScheduleTimeBlockCategory, string> = {
  theory_class: 'Theorieunterricht',
  team_meeting: 'Dienstbesprechung / Team',
  admin_office: 'Büro / Verwaltung / Pflege',
  absence_sick: 'Krankheit / Ausfall',
  other: 'Sonstiger Blocker',
};

export const SCHEDULE_TIME_BLOCK_CATEGORY_SHORT: Record<ScheduleTimeBlockCategory, string> = {
  theory_class: 'Theorie',
  team_meeting: 'Besprechung',
  admin_office: 'Büro / Pflege',
  absence_sick: 'Ausfall',
  other: 'Sonstiges',
};

export const SCHEDULE_TIME_BLOCK_BADGE_CLASSES: Record<ScheduleTimeBlockCategory, string> = {
  theory_class: 'border-violet-300 bg-violet-50 text-violet-950',
  team_meeting: 'border-purple-300 bg-purple-50 text-purple-950',
  admin_office: 'border-slate-300 bg-slate-100 text-slate-800',
  absence_sick: 'border-rose-300 bg-rose-50 text-rose-950',
  other: 'border-fuchsia-300 bg-fuchsia-50 text-fuchsia-950',
};

export interface ScheduleTimeBlockPreset {
  id: string;
  chipLabel: string;
  title: string;
  blockCategory: ScheduleTimeBlockCategory;
  startTime: string;
  endTime: string;
  bufferBeforeMin: number;
  bufferAfterMin: number;
}

export const SCHEDULE_TIME_BLOCK_QUICK_PRESETS: ReadonlyArray<ScheduleTimeBlockPreset> = [
  {
    id: 'theory_evening_1800',
    chipLabel: 'Theorie 18:00–19:30',
    title: 'Theorieunterricht',
    blockCategory: 'theory_class',
    startTime: '18:00',
    endTime: '19:30',
    bufferBeforeMin: 15,
    bufferAfterMin: 0,
  },
  {
    id: 'theory_late_1730',
    chipLabel: 'Theorie 17:30–19:00',
    title: 'Theorieunterricht',
    blockCategory: 'theory_class',
    startTime: '17:30',
    endTime: '19:00',
    bufferBeforeMin: 15,
    bufferAfterMin: 0,
  },
  {
    id: 'theory_extra_1930',
    chipLabel: 'Zusatzstoff B/A 19:30–21:00',
    title: 'Zusatzstoff Klasse B / A',
    blockCategory: 'theory_class',
    startTime: '19:30',
    endTime: '21:00',
    bufferBeforeMin: 10,
    bufferAfterMin: 0,
  },
  {
    id: 'team_meeting_1200',
    chipLabel: 'Dienstbesprechung 12:00–13:00',
    title: 'Dienstbesprechung / Team',
    blockCategory: 'team_meeting',
    startTime: '12:00',
    endTime: '13:00',
    bufferBeforeMin: 0,
    bufferAfterMin: 0,
  },
];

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

export interface ScheduleTimeBlockDaySummary {
  blocksCount: number;
  theoryMinutes: number;
  otherDutyMinutes: number;
  totalDutyMinutes: number;
}

export function computeScheduleTimeBlockDaySummary(params: {
  blocks: ScheduleTimeBlockDto[];
  instructorId: string;
  date: string;
}): ScheduleTimeBlockDaySummary {
  const relevant = params.blocks.filter(
    (b) =>
      b.blockDate === params.date &&
      doesScheduleTimeBlockApplyToInstructor(b, params.instructorId),
  );
  let theoryMinutes = 0;
  let otherDutyMinutes = 0;
  for (const b of relevant) {
    const dur = Math.max(0, timeToMinutes(b.endTime) - timeToMinutes(b.startTime));
    if (b.blockCategory === 'theory_class') {
      theoryMinutes += dur;
    } else {
      otherDutyMinutes += dur;
    }
  }
  return {
    blocksCount: relevant.length,
    theoryMinutes,
    otherDutyMinutes,
    totalDutyMinutes: theoryMinutes + otherDutyMinutes,
  };
}

export function findLocalRidesConflictingWithBlock(params: {
  block: {
    instructorId: string | null;
    blockDate: string;
    startTime: string;
    endTime: string;
    bufferBeforeMin?: number;
    bufferAfterMin?: number;
  };
  lessons: PlannedRideDto[];
  students: StudentDto[];
}): ScheduleTimeBlockConflictRideDto[] {
  const { block, lessons, students } = params;
  if (!block.blockDate || !block.startTime || !block.endTime || block.endTime <= block.startTime) {
    return [];
  }
  const win = computeEffectiveBlockWindow(block);
  const conflicts: ScheduleTimeBlockConflictRideDto[] = [];

  for (const r of lessons) {
    if (r.date !== block.blockDate || !isRideActiveStatus(r.status)) continue;
    if (block.instructorId && r.instructorId !== block.instructorId) continue;
    const rStart = timeToMinutes(r.startTime);
    const rEnd = timeToMinutes(r.endTime);
    if (!(rStart < win.effEndMin && win.effStartMin < rEnd)) continue;
    const coreOverlap = rStart < win.coreEndMin && win.coreStartMin < rEnd;
    const stu = students.find((s) => s.id === r.studentId);
    conflicts.push({
      rideId: r.id,
      date: r.date,
      startTime: r.startTime,
      endTime: r.endTime,
      studentId: r.studentId,
      studentName: stu?.fullName || 'Fahrschüler',
      instructorId: r.instructorId,
      instructorName: r.instructorName || 'Fahrlehrer',
      vehicleCode: r.vehicleCode || 'Fahrzeug',
      category: r.category ?? 'regular',
      status: r.status,
      overlapType: coreOverlap ? 'core' : 'buffer',
    });
  }

  return conflicts.sort((a, b) => a.startTime.localeCompare(b.startTime));
}
