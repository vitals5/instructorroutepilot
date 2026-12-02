import { describe, expect, it } from 'vitest';
import { parseSingleLineAddress } from '../domain/address';
import { ALL_LICENSE_CLASSES, getB197PhaseInfo } from '../domain/trainingRules';

describe('Student import domain helpers (B197 threshold & address splitting)', () => {
  it('immediately switches imported B197 student with >= 5 regular units to manual vehicle phase', () => {
    const phaseAtZero = getB197PhaseInfo(0, 5, 10);
    expect(phaseAtZero.inManualPhase).toBe(false);
    expect(phaseAtZero.remainingBeforeManual).toBe(4);

    const phaseAtSix = getB197PhaseInfo(6, 5, 10);
    expect(phaseAtSix.inManualPhase).toBe(true);
    expect(phaseAtSix.remainingBeforeManual).toBe(0);
    expect(phaseAtSix.label).toContain('Schaltphase aktiv');
  });

  it('parses combined single-line German addresses and validates supported license classes', () => {
    expect(parseSingleLineAddress('Bahnhofstraße 12, 94315 Straubing')).toEqual({
      street: 'Bahnhofstraße 12',
      postalCode: '94315',
      city: 'Straubing',
    });
    expect(ALL_LICENSE_CLASSES).toContain('B197');
  });
});
