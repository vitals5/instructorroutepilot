import { describe, expect, it } from 'vitest';
import { APP_VERSION_INFO, buildVersionInfo } from '../domain/version';

describe('InstructorRoutePilot version metadata', () => {
  it('exposes the current package version and build metadata', () => {
    expect(APP_VERSION_INFO.version).toBe('1.0.1');
    expect(APP_VERSION_INFO.commit.length).toBeGreaterThan(0);
    expect(APP_VERSION_INFO.buildTime.length).toBeGreaterThan(0);
    expect(APP_VERSION_INFO.label).toBe(
      `v1.0.1 · ${APP_VERSION_INFO.commit}`,
    );
    expect(APP_VERSION_INFO.tooltip).toContain('InstructorRoutePilot v1.0.1');
  });

  it('formats cleanly when commit is empty', () => {
    const info = buildVersionInfo('2.0.0', '', '30.11.2026, 11:00 Uhr');
    expect(info.label).toBe('v2.0.0');
    expect(info.tooltip).toBe('InstructorRoutePilot v2.0.0 · Stand: 30.11.2026, 11:00 Uhr');
  });
});
