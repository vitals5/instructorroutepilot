import { describe, expect, it } from 'vitest';
import { APP_VERSION_INFO, buildVersionInfo } from '../domain/version';

describe('Fahrschulen RoutePilot version metadata', () => {
  it('exposes the current package version and build metadata', () => {
    expect(APP_VERSION_INFO.version).toBe('2.12.0');
    expect(APP_VERSION_INFO.commit.length).toBeGreaterThan(0);
    expect(APP_VERSION_INFO.buildTime.length).toBeGreaterThan(0);
    expect(APP_VERSION_INFO.label).toBe(
      `v2.12.0 · ${APP_VERSION_INFO.commit}`,
    );
    expect(APP_VERSION_INFO.tooltip).toContain('Fahrschulen RoutePilot v2.12.0');
  });

  it('formats cleanly when commit is empty', () => {
    const info = buildVersionInfo('2.12.0', '', '30.11.2026, 11:00 Uhr');
    expect(info.label).toBe('v2.12.0');
    expect(info.tooltip).toBe('Fahrschulen RoutePilot v2.12.0 · Stand: 30.11.2026, 11:00 Uhr');
  });
});
