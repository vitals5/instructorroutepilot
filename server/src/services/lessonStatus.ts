import type { LessonStatus } from '../types.js';

export const INSTRUCTOR_LESSON_STATUSES = [
  'draft',
  'confirmed',
  'locked',
  'completed',
  'cancelled',
  'no_show',
] as const;

export const STUDENT_ACTION_STATUSES = ['confirmed', 'cancelled'] as const;

export type StudentActionStatus = (typeof STUDENT_ACTION_STATUSES)[number];

export function getBerlinTodayIso(now: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/Berlin',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
}

export function resolveStudentStatusChange(params: {
  currentStatus: LessonStatus;
  requestedStatus: StudentActionStatus;
  lessonDate: string;
  todayIso: string;
  currentNote: string | null;
}):
  | { ok: true; nextStatus: LessonStatus; nextNote: string | null }
  | { ok: false; error: string } {
  if (params.currentStatus === 'completed' || params.currentStatus === 'no_show') {
    return {
      ok: false,
      error: 'Abgeschlossene oder ausgefallene Termine können nicht mehr geändert werden.',
    };
  }
  if (params.lessonDate < params.todayIso) {
    return {
      ok: false,
      error: 'Vergangene Termine können nicht mehr geändert werden.',
    };
  }

  if (params.requestedStatus === 'confirmed') {
    if (params.currentStatus === 'cancelled') {
      return {
        ok: false,
        error:
          'Abgesagte Termine können nur vom Fahrlehrer wieder aktiviert werden.',
      };
    }
    if (params.currentStatus === 'locked') {
      return {
        ok: true,
        nextStatus: 'locked',
        nextNote: params.currentNote,
      };
    }
    return {
      ok: true,
      nextStatus: 'confirmed',
      nextNote: params.currentNote,
    };
  }

  const cancelPrefix = 'Vom Fahrschüler abgesagt';
  const existingNote = (params.currentNote ?? '').trim();
  const rawNext = existingNote.toLowerCase().includes(cancelPrefix.toLowerCase())
    ? existingNote
    : existingNote
      ? `${cancelPrefix} · ${existingNote}`
      : cancelPrefix;

  return {
    ok: true,
    nextStatus: 'cancelled',
    nextNote: rawNext.slice(0, 600),
  };
}
