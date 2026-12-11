import { describe, expect, it } from 'vitest';
import {
  DEFAULT_CANCELLATION_POLICY,
  evaluateCancellationPolicy,
  normalizeCancellationPolicy,
} from '../domain/cancellationPolicies';

describe('LH-M03: Konfigurierbare Absagefristen (evaluateCancellationPolicy)', () => {
  it('wendet Werktags-Standardfrist vs. Wochenend-Frist korrekt an', () => {
    const policy = normalizeCancellationPolicy({
      ...DEFAULT_CANCELLATION_POLICY,
      freeCancellationHours: 24,
      weekendFreeCancellationHours: 48,
      billableOnLateCancel: true,
    });

    // Werktag (Dienstag, 2026-06-16 14:00) -> 30h vorher noch kostenfrei (< 48h, >= 24h)
    const weekdayOk = evaluateCancellationPolicy({
      lessonDateIso: '2026-06-16',
      startTime: '14:00',
      policy,
      studentLicenseClass: 'B',
      now: new Date('2026-06-15T08:00:00'),
    });
    expect(weekdayOk.effectiveFreeCancellationHours).toBe(24);
    expect(weekdayOk.isLateCancellation).toBe(false);
    expect(weekdayOk.isBillable).toBe(false);
    expect(weekdayOk.withinStandbyRadarWindow).toBe(true);

    // Samstag (2026-06-20 14:00) -> 30h vorher bereits verspätet wegen 48h-Wochenendfrist
    const weekendLate = evaluateCancellationPolicy({
      lessonDateIso: '2026-06-20',
      startTime: '14:00',
      policy,
      studentLicenseClass: 'B',
      now: new Date('2026-06-19T08:00:00'),
    });
    expect(weekendLate.effectiveFreeCancellationHours).toBe(48);
    expect(weekendLate.isLateCancellation).toBe(true);
    expect(weekendLate.isBillable).toBe(true);
    expect(weekendLate.billableReason).toContain('Wochenend-Frist (48 Std.)');
  });

  it('priorisiert individuelle Schüler-Frist vor Klassen-Override vor Wochenend-/Standardfrist', () => {
    const policy = normalizeCancellationPolicy({
      freeCancellationHours: 24,
      weekendFreeCancellationHours: 48,
      cancellationClassOverrides: { BE: 72 },
      billableOnLateCancel: true,
      autoTriggerStandbyRadar: true,
      standbyRadarTriggerHours: 72,
    });

    // Klassen-Override BE (72 Std.) greift vor Werktag (24 Std.) & Wochenende (48 Std.)
    const classOverride = evaluateCancellationPolicy({
      lessonDateIso: '2026-06-16',
      startTime: '10:00',
      policy,
      studentLicenseClass: 'BE',
      now: new Date('2026-06-14T08:00:00'), // 50 Std. vorher -> verspätet bei 72h BE-Frist
    });
    expect(classOverride.effectiveFreeCancellationHours).toBe(72);
    expect(classOverride.isLateCancellation).toBe(true);
    expect(classOverride.isBillable).toBe(true);
    expect(classOverride.effectiveRuleLabel).toContain('Klasse BE (72 Std.)');

    // Individuelle Schüler-Frist (12 Std.) überschreibt sogar BE-Override (72 Std.)
    const studentOverride = evaluateCancellationPolicy({
      lessonDateIso: '2026-06-16',
      startTime: '10:00',
      policy,
      studentLicenseClass: 'BE',
      studentCustomFreeCancellationHours: 12,
      now: new Date('2026-06-15T18:00:00'), // 16 Std. vorher -> kostenfrei!
    });
    expect(studentOverride.effectiveFreeCancellationHours).toBe(12);
    expect(studentOverride.isLateCancellation).toBe(false);
    expect(studentOverride.isBillable).toBe(false);
    expect(studentOverride.effectiveRuleLabel).toContain('Individuelle Schüler-Frist (12 Std.)');
  });

  it('behandelt billableOnLateCancel = false als unbezahlte Kurzfrist-Warnung und prüft Standby-72h-Fenster', () => {
    const policy = normalizeCancellationPolicy({
      freeCancellationHours: 24,
      billableOnLateCancel: false,
      standbyRadarTriggerHours: 72,
    });

    const lateNonBillable = evaluateCancellationPolicy({
      lessonDateIso: '2026-06-16',
      startTime: '10:00',
      policy,
      now: new Date('2026-06-16T02:00:00'), // 8h vorher
    });
    expect(lateNonBillable.isLateCancellation).toBe(true);
    expect(lateNonBillable.isBillable).toBe(false);
    expect(lateNonBillable.withinStandbyRadarWindow).toBe(true);

    const farFuture = evaluateCancellationPolicy({
      lessonDateIso: '2026-06-25',
      startTime: '10:00',
      policy,
      now: new Date('2026-06-16T10:00:00'), // 9 Tage = 216h vorher
    });
    expect(farFuture.withinStandbyRadarWindow).toBe(false);
  });
});
