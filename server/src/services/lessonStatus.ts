import type { LessonStatus } from '../types.js';

export const INSTRUCTOR_LESSON_STATUSES = [
  'draft',
  'confirmed',
  'locked',
  'completed',
  'cancelled',
  'cancelled_by_student',
  'cancelled_by_school',
  'cancelled_billable',
  'cancelled_free',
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
  reason?: string | null;
}):
  | { ok: true; nextStatus: LessonStatus; nextNote: string | null; cleanReason: string | null }
  | { ok: false; error: string } {
  if (
    params.currentStatus === 'completed' ||
    params.currentStatus === 'cancelled_by_school' ||
    params.currentStatus === 'cancelled_billable' ||
    params.currentStatus === 'cancelled_free' ||
    params.currentStatus === 'no_show'
  ) {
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
    if (
      params.currentStatus === 'cancelled' ||
      params.currentStatus === 'cancelled_by_student'
    ) {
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
        cleanReason: null,
      };
    }
    return {
      ok: true,
      nextStatus: 'confirmed',
      nextNote: params.currentNote,
      cleanReason: null,
    };
  }

  const cleanReason = (params.reason ?? '').trim().slice(0, 400) || null;
  const cancelLabel = cleanReason
    ? `Vom Fahrschüler abgesagt (Grund: ${cleanReason})`
    : 'Vom Fahrschüler abgesagt';
  const existingNote = (params.currentNote ?? '').trim();
  const rawNext = existingNote.toLowerCase().includes('vom fahrschüler abgesagt')
    ? cleanReason
      ? `${cancelLabel}`
      : existingNote
    : existingNote
      ? `${cancelLabel} · ${existingNote}`
      : cancelLabel;

  return {
    ok: true,
    nextStatus: 'cancelled_by_student',
    nextNote: rawNext.slice(0, 600),
    cleanReason,
  };
}
