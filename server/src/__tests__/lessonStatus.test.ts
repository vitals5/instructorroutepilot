import { describe, expect, it } from 'vitest';
import { resolveStudentStatusChange } from '../services/lessonStatus.js';

describe('Student lesson status transitions', () => {
  it('confirms a draft lesson for today or future dates', () => {
    const todayRes = resolveStudentStatusChange({
      currentStatus: 'draft',
      requestedStatus: 'confirmed',
      lessonDate: '2026-11-30',
      todayIso: '2026-11-30',
      currentNote: 'KI-Planung',
    });
    expect(todayRes).toEqual({
      ok: true,
      nextStatus: 'confirmed',
      nextNote: 'KI-Planung',
    });

    const futureRes = resolveStudentStatusChange({
      currentStatus: 'draft',
      requestedStatus: 'confirmed',
      lessonDate: '2026-12-03',
      todayIso: '2026-11-30',
      currentNote: null,
    });
    expect(futureRes).toEqual({
      ok: true,
      nextStatus: 'confirmed',
      nextNote: null,
    });
  });

  it('keeps an instructor-locked lesson locked when student confirms', () => {
    const res = resolveStudentStatusChange({
      currentStatus: 'locked',
      requestedStatus: 'confirmed',
      lessonDate: '2026-12-01',
      todayIso: '2026-11-30',
      currentNote: 'Prüfungsvorbereitung',
    });
    expect(res).toEqual({
      ok: true,
      nextStatus: 'locked',
      nextNote: 'Prüfungsvorbereitung',
    });
  });

  it('cancels draft/confirmed/locked lessons and records cancellation note without duplication', () => {
    const firstCancel = resolveStudentStatusChange({
      currentStatus: 'confirmed',
      requestedStatus: 'cancelled',
      lessonDate: '2026-12-01',
      todayIso: '2026-11-30',
      currentNote: 'Abholung Bahnhof',
    });
    expect(firstCancel).toEqual({
      ok: true,
      nextStatus: 'cancelled',
      nextNote: 'Vom Fahrschüler abgesagt · Abholung Bahnhof',
    });

    const secondCancel = resolveStudentStatusChange({
      currentStatus: 'locked',
      requestedStatus: 'cancelled',
      lessonDate: '2026-12-01',
      todayIso: '2026-11-30',
      currentNote: 'Vom Fahrschüler abgesagt · Abholung Bahnhof',
    });
    expect(secondCancel).toEqual({
      ok: true,
      nextStatus: 'cancelled',
      nextNote: 'Vom Fahrschüler abgesagt · Abholung Bahnhof',
    });

    const emptyNoteCancel = resolveStudentStatusChange({
      currentStatus: 'draft',
      requestedStatus: 'cancelled',
      lessonDate: '2026-11-30',
      todayIso: '2026-11-30',
      currentNote: null,
    });
    expect(emptyNoteCancel).toEqual({
      ok: true,
      nextStatus: 'cancelled',
      nextNote: 'Vom Fahrschüler abgesagt',
    });
  });

  it('rejects re-confirming an already cancelled lesson by student', () => {
    const res = resolveStudentStatusChange({
      currentStatus: 'cancelled',
      requestedStatus: 'confirmed',
      lessonDate: '2026-12-02',
      todayIso: '2026-11-30',
      currentNote: 'Vom Fahrschüler abgesagt',
    });
    expect(res.ok).toBe(false);
  });

  it('rejects status changes on past, completed, or no_show lessons', () => {
    const res = resolveStudentStatusChange({
      currentStatus: 'confirmed',
      requestedStatus: 'cancelled',
      lessonDate: '2026-11-29',
      todayIso: '2026-11-30',
      currentNote: null,
    });
    expect(res.ok).toBe(false);

    const completedRes = resolveStudentStatusChange({
      currentStatus: 'completed',
      requestedStatus: 'cancelled',
      lessonDate: '2026-12-01',
      todayIso: '2026-11-30',
      currentNote: null,
    });
    expect(completedRes.ok).toBe(false);

    const noShowRes = resolveStudentStatusChange({
      currentStatus: 'no_show',
      requestedStatus: 'confirmed',
      lessonDate: '2026-12-01',
      todayIso: '2026-11-30',
      currentNote: null,
    });
    expect(noShowRes.ok).toBe(false);
  });
});
