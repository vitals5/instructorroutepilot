import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  detectIosDevice,
  isStandaloneDisplayMode,
  resolveServiceWorkerUrls,
  shouldRegisterServiceWorker,
} from '../services/pwa';

interface WebManifest {
  id: string;
  start_url: string;
  scope: string;
  name: string;
  short_name: string;
  display: string;
  theme_color: string;
  background_color: string;
  icons: Array<{ src: string; sizes: string; type: string; purpose?: string }>;
}

describe('Fahrschulen RoutePilot PWA helpers & manifest', () => {
  it('enables service worker only for HTTPS or localhost web builds', () => {
    expect(
      shouldRegisterServiceWorker({
        isDev: false,
        isElectron: false,
        protocol: 'https:',
        hostname: 'instructorroutepilot.vs-net.uk',
        hasServiceWorkerApi: true,
      }),
    ).toBe(true);

    expect(
      shouldRegisterServiceWorker({
        isDev: false,
        isElectron: true,
        protocol: 'https:',
        hostname: 'instructorroutepilot.vs-net.uk',
        hasServiceWorkerApi: true,
      }),
    ).toBe(false);

    expect(
      shouldRegisterServiceWorker({
        isDev: true,
        isElectron: false,
        protocol: 'http:',
        hostname: 'localhost',
        hasServiceWorkerApi: true,
      }),
    ).toBe(false);
  });

  it('resolves base paths cleanly', () => {
    expect(resolveServiceWorkerUrls('./')).toEqual({
      scriptUrl: './sw.js',
      scope: './',
    });
    expect(resolveServiceWorkerUrls('/')).toEqual({
      scriptUrl: '/sw.js',
      scope: '/',
    });
  });

  it('detects iOS & standalone display mode', () => {
    expect(
      detectIosDevice('Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X)'),
    ).toBe(true);
    expect(
      isStandaloneDisplayMode({
        matchMedia: (q) => ({ matches: q === '(display-mode: standalone)' }),
      }),
    ).toBe(true);
  });

  it('ships valid Fahrschulen RoutePilot manifest and all referenced PNG icons', () => {
    const publicDir = resolve(process.cwd(), 'public');
    const manifestPath = resolve(publicDir, 'manifest.webmanifest');
    expect(existsSync(manifestPath)).toBe(true);

    const manifest = JSON.parse(readFileSync(manifestPath, 'utf8')) as WebManifest;
    expect(manifest.id).toBe('./');
    expect(manifest.start_url).toBe('./');
    expect(manifest.scope).toBe('./');
    expect(manifest.short_name).toBe('Fahrschulen RoutePilot');
    expect(manifest.display).toBe('standalone');
    expect(manifest.icons.length).toBeGreaterThanOrEqual(3);

    for (const icon of manifest.icons) {
      expect(existsSync(resolve(publicDir, icon.src.replace(/^\.\//, '')))).toBe(true);
    }
    expect(existsSync(resolve(publicDir, 'icons/apple-touch-icon.png'))).toBe(true);
  });
});
