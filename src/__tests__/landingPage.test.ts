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
    expect(html).toContain(
      '<meta name="google-site-verification" content="7bgMAYrYwgulIiAGJxW05F6QnE191X5HbfjDtxeF7io" />',
    );
    expect(html).toContain('<meta name="robots" content="index, follow" />');
    expect(html).toContain(
      'rel="canonical" href="https://instructorroutepilot.vs-net.uk/landing.html"',
    );
    expect(html).toContain('property="og:title"');
    expect(html).toContain('property="og:description"');
    expect(html).toContain('property="og:image"');
    expect(html).toContain('landing-banner.png');
    expect(html).toContain(
      'property="og:url" content="https://instructorroutepilot.vs-net.uk/landing.html"',
    );
    expect(html).toContain('/src/landing-main.tsx');

    const jsonLdMatch = html.match(
      /<script type="application\/ld\+json">([\s\S]*?)<\/script>/,
    );
    expect(jsonLdMatch).not.toBeNull();
    const jsonLd = JSON.parse(jsonLdMatch![1]) as {
      '@type'?: string;
      name?: string;
      softwareVersion?: string;
      url?: string;
      applicationCategory?: string;
      offers?: { price?: string; priceCurrency?: string };
    };
    expect(jsonLd['@type']).toBe('SoftwareApplication');
    expect(jsonLd.name).toBe('Fahrschulen RoutePilot');
    expect(jsonLd.softwareVersion).toBe('2.19.0');
    expect(jsonLd.url).toBe('https://instructorroutepilot.vs-net.uk/landing.html');
    expect(jsonLd.applicationCategory).toBe('BusinessApplication');
    expect(jsonLd.offers?.price).toBe('0');
    expect(jsonLd.offers?.priceCurrency).toBe('EUR');

    // No external tracking/analytics or third-party font scripts
    expect(html.toLowerCase()).not.toContain('googletagmanager');
    expect(html.toLowerCase()).not.toContain('google-analytics');
    expect(html.toLowerCase()).not.toContain('fonts.googleapis');
  });

  it('ships Google Search Console verification, index.html SEO metadata, robots.txt, sitemap.xml & SW bypass', () => {
    const appHtmlPath = resolve(process.cwd(), 'index.html');
    expect(existsSync(appHtmlPath)).toBe(true);
    const appHtml = readFileSync(appHtmlPath, 'utf8');
    expect(appHtml).toContain(
      '<meta name="google-site-verification" content="7bgMAYrYwgulIiAGJxW05F6QnE191X5HbfjDtxeF7io" />',
    );
    expect(appHtml).toContain('<meta name="robots" content="index, follow" />');
    expect(appHtml).toContain('rel="canonical" href="https://instructorroutepilot.vs-net.uk/"');
    expect(appHtml).toContain(
      'property="og:url" content="https://instructorroutepilot.vs-net.uk/"',
    );
    expect(appHtml.toLowerCase()).not.toContain('googletagmanager');
    expect(appHtml.toLowerCase()).not.toContain('google-analytics');
    expect(appHtml.toLowerCase()).not.toContain('fonts.googleapis');

    const verificationFile = resolve(process.cwd(), 'public', 'google003bac8681b47037.html');
    expect(existsSync(verificationFile)).toBe(false);

    const robotsPath = resolve(process.cwd(), 'public', 'robots.txt');
    expect(existsSync(robotsPath)).toBe(true);
    const robotsTxt = readFileSync(robotsPath, 'utf8');
    expect(robotsTxt).toContain('Allow: /');
    expect(robotsTxt).toContain('Sitemap: https://instructorroutepilot.vs-net.uk/sitemap.xml');

    const sitemapPath = resolve(process.cwd(), 'public', 'sitemap.xml');
    expect(existsSync(sitemapPath)).toBe(true);
    const sitemapXml = readFileSync(sitemapPath, 'utf8');
    expect(sitemapXml).toContain('<loc>https://instructorroutepilot.vs-net.uk/landing.html</loc>');
    expect(sitemapXml).toContain('<loc>https://instructorroutepilot.vs-net.uk/</loc>');

    const viteConfig = readFileSync(resolve(process.cwd(), 'vite.config.ts'), 'utf8');
    expect(viteConfig).toContain('robots\\\\.txt|sitemap\\\\.xml|google[a-z0-9]+\\\\.html');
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
    expect(landingText).toContain('495');
    expect(landingText).toContain('FahrlG');
    expect(landingText).toContain('Ausbildungsnachweis');
    expect(landingText).toContain('Prüfungstag');
    expect(landingText).toContain('Wirtschaftlichkeits-Report');
    expect(landingText).toContain('Delta-Abgleich');
    expect(landingText).toContain('Theorieunterricht');
    expect(landingText).toContain('Rollback');
    expect(landingText).toContain('2-Wochen-Wechsel');
    expect(landingText).toContain('Verfügbarkeitsfenster');
    expect(landingText).toContain('WebCal');
    expect(landingText).toContain('Entwurfsmodus');
    expect(landingText).toContain('Ride-Buddy');
    expect(landingText).toContain('Vertretungs');
    expect(landingText).toContain('Serientermine');
    expect(landingText).toContain('Kompetenz-Ampel');
    expect(landingText).toContain('Terminfinder');
    expect(landingText).toContain('Wo steht das Auto');
    expect(landingText).toContain('Tagesend');
    expect(landingText).toContain('Dunkelheits');
    expect(landingText).toContain('Slot-Tausch');
    expect(landingText).toContain('Wochenbriefing');
    expect(landingText).toContain('Onboarding');
  });
});
