import { describe, expect, it } from 'vitest';
import {
  INSTRUCTOR_LESSON_STATUSES,
  resolveStudentStatusChange,
} from '../services/lessonStatus.js';
import { isRideActiveStatus } from '../services/trainingRules.js';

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
      cleanReason: null,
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
      cleanReason: null,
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
      cleanReason: null,
    });
  });

  it('cancels draft/confirmed/locked lessons as cancelled_by_student with optional reason without duplication', () => {
    const firstCancel = resolveStudentStatusChange({
      currentStatus: 'confirmed',
      requestedStatus: 'cancelled',
      lessonDate: '2026-12-01',
      todayIso: '2026-11-30',
      currentNote: 'Abholung Bahnhof',
    });
    expect(firstCancel).toEqual({
      ok: true,
      nextStatus: 'cancelled_by_student',
      nextNote: 'Vom Fahrschüler abgesagt · Abholung Bahnhof',
      cleanReason: null,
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
      nextStatus: 'cancelled_by_student',
      nextNote: 'Vom Fahrschüler abgesagt · Abholung Bahnhof',
      cleanReason: null,
    });

    const reasonCancel = resolveStudentStatusChange({
      currentStatus: 'confirmed',
      requestedStatus: 'cancelled',
      lessonDate: '2026-12-01',
      todayIso: '2026-11-30',
      currentNote: null,
      reason: '  Fieber / Krankmeldung  ',
    });
    expect(reasonCancel).toEqual({
      ok: true,
      nextStatus: 'cancelled_by_student',
      nextNote: 'Vom Fahrschüler abgesagt (Grund: Fieber / Krankmeldung)',
      cleanReason: 'Fieber / Krankmeldung',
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
      nextStatus: 'cancelled_by_student',
      nextNote: 'Vom Fahrschüler abgesagt',
      cleanReason: null,
    });
  });

  it('rejects re-confirming an already cancelled or cancelled_by_student lesson by student', () => {
    const res = resolveStudentStatusChange({
      currentStatus: 'cancelled',
      requestedStatus: 'confirmed',
      lessonDate: '2026-12-02',
      todayIso: '2026-11-30',
      currentNote: 'Vom Fahrschüler abgesagt',
    });
    expect(res.ok).toBe(false);

    const resStudentCancelled = resolveStudentStatusChange({
      currentStatus: 'cancelled_by_student',
      requestedStatus: 'confirmed',
      lessonDate: '2026-12-02',
      todayIso: '2026-11-30',
      currentNote: 'Vom Fahrschüler abgesagt',
    });
    expect(resStudentCancelled.ok).toBe(false);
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

  it('treats cancelled_billable as inactive and blocks student modifications', () => {
    expect(INSTRUCTOR_LESSON_STATUSES).toContain('cancelled_billable');
    expect(isRideActiveStatus('cancelled_billable')).toBe(false);
    expect(isRideActiveStatus('completed')).toBe(true);

    const cancelAttempt = resolveStudentStatusChange({
      currentStatus: 'cancelled_billable',
      requestedStatus: 'cancelled',
      lessonDate: '2026-12-05',
      todayIso: '2026-11-30',
      currentNote: null,
    });
    expect(cancelAttempt.ok).toBe(false);

    const confirmAttempt = resolveStudentStatusChange({
      currentStatus: 'cancelled_billable',
      requestedStatus: 'confirmed',
      lessonDate: '2026-12-05',
      todayIso: '2026-11-30',
      currentNote: null,
    });
    expect(confirmAttempt.ok).toBe(false);
  });
});
