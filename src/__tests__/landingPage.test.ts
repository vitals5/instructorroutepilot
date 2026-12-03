import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { extractAuthModeFromLocation } from '../domain/authRoute';
import {
  FAQ_ITEMS,
  LANDING_NAV_ITEMS,
  PARALLEL_ARGUMENTS,
  PARALLEL_COMPARISON,
} from '../landing/landingData';
import {
  LANDING_THEME_STORAGE_KEY,
  resolveInitialLandingTheme,
  saveLandingTheme,
} from '../landing/theme';

describe('Fahrschulen RoutePilot landing page, screenshots & routing', () => {
  it('ships landing.html with complete SEO, OpenGraph metadata and zero external trackers', () => {
    const htmlPath = resolve(process.cwd(), 'landing.html');
    expect(existsSync(htmlPath)).toBe(true);

    const html = readFileSync(htmlPath, 'utf8');
    expect(html).toContain('<title>Fahrschulen RoutePilot');
    expect(html).toContain('name="description"');
    expect(html).toContain('rel="canonical" href="https://fahrschulen-routepilot.vs-net.uk"');
    expect(html).toContain('property="og:title"');
    expect(html).toContain('property="og:description"');
    expect(html).toContain('property="og:image"');
    expect(html).toContain('landing-banner.png');
    expect(html).toContain('property="og:url" content="https://fahrschulen-routepilot.vs-net.uk"');
    expect(html).toContain('/src/landing-main.tsx');

    // No external tracking/analytics or third-party font scripts
    expect(html.toLowerCase()).not.toContain('googletagmanager');
    expect(html.toLowerCase()).not.toContain('google-analytics');
    expect(html.toLowerCase()).not.toContain('fonts.googleapis');
  });

  it('ships optimized WebP and PNG screenshots for all desktop and mobile showcase views', () => {
    const screenshotsDir = resolve(process.cwd(), 'public', 'screenshots');
    const pngMagic = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

    const expectedBaseNames = [
      'calendar-map-desktop',
      'ai-planner-desktop',
      'students-counters-desktop',
      'fleet-branches-desktop',
      'mobile-instructor',
      'mobile-student',
    ];

    for (const baseName of expectedBaseNames) {
      const pngPath = resolve(screenshotsDir, `${baseName}.png`);
      const webpPath = resolve(screenshotsDir, `${baseName}.webp`);
      expect(existsSync(pngPath)).toBe(true);
      expect(existsSync(webpPath)).toBe(true);

      const pngBytes = readFileSync(pngPath);
      const webpBytes = readFileSync(webpPath);
      expect(pngBytes.subarray(0, 8)).toEqual(pngMagic);
      expect(webpBytes.subarray(0, 4).toString('ascii')).toBe('RIFF');
      expect(webpBytes.subarray(8, 12).toString('ascii')).toBe('WEBP');
    }
  });

  it('resolves and persists light/dark theme from storage or prefers-color-scheme', () => {
    const store = new Map<string, string>();
    const storageMock = {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, val: string) => {
        store.set(key, val);
      },
    };

    expect(resolveInitialLandingTheme(storageMock, false)).toBe('light');
    expect(resolveInitialLandingTheme(storageMock, true)).toBe('dark');

    saveLandingTheme('dark', storageMock);
    expect(store.get(LANDING_THEME_STORAGE_KEY)).toBe('dark');
    expect(resolveInitialLandingTheme(storageMock, false)).toBe('dark');

    saveLandingTheme('light', storageMock);
    expect(resolveInitialLandingTheme(storageMock, true)).toBe('light');
  });

  it('parses login/register/verify entry routes without interfering with invites or legal hashes', () => {
    expect(extractAuthModeFromLocation({ hash: '#register' })).toBe('register');
    expect(extractAuthModeFromLocation({ hash: '#/register' })).toBe('register');
    expect(extractAuthModeFromLocation({ search: '?mode=register' })).toBe('register');
    expect(extractAuthModeFromLocation({ hash: '#login' })).toBe('login');
    expect(extractAuthModeFromLocation({ hash: '#/login' })).toBe('login');
    expect(extractAuthModeFromLocation({ hash: '#verify' })).toBe('verify');

    expect(extractAuthModeFromLocation({ hash: '#/invite?token=abc' })).toBeNull();
    expect(extractAuthModeFromLocation({ hash: '#/staff-invite?token=xyz' })).toBeNull();
    expect(extractAuthModeFromLocation({ hash: '#/verify-email?token=123' })).toBeNull();
    expect(extractAuthModeFromLocation({ hash: '#/impressum' })).toBeNull();
    expect(extractAuthModeFromLocation({ hash: '' })).toBeNull();
  });

  it('includes vendor-neutral parallel-operation positioning, 5 practice arguments, and parallel FAQ', () => {
    expect(LANDING_NAV_ITEMS.some((item) => item.href === '#parallelbetrieb')).toBe(true);
    expect(PARALLEL_COMPARISON.classic.points.length).toBeGreaterThanOrEqual(4);
    expect(PARALLEL_COMPARISON.routepilot.points.length).toBeGreaterThanOrEqual(4);
    expect(PARALLEL_ARGUMENTS).toHaveLength(5);
    expect(FAQ_ITEMS.some((item) => item.id === 'faq-existing-system')).toBe(true);
    expect(FAQ_ITEMS.some((item) => item.id === 'faq-import')).toBe(true);
    expect(FAQ_ITEMS.some((item) => item.id === 'faq-cancellations-exams')).toBe(true);

    const landingText = [
      readFileSync(resolve(process.cwd(), 'src/landing/landingData.ts'), 'utf8'),
      readFileSync(resolve(process.cwd(), 'src/landing/LandingPage.tsx'), 'utf8'),
      readFileSync(resolve(process.cwd(), 'landing.html'), 'utf8'),
    ].join('\n');

    expect(landingText).toContain('Parallelbetrieb');
    expect(landingText).toContain('Verwaltungs-');
    expect(landingText).toContain('Prüfungs-Countdown');
    expect(landingText).toContain('Spontan-Nachrücker-Radar');
  });
});
