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
    expect(manifest.icons.some((icon) => icon.src === './icons/icon-192-v2.png')).toBe(true);
    expect(manifest.icons.some((icon) => icon.src === './icons/icon-256-v2.png')).toBe(true);
    expect(manifest.icons.some((icon) => icon.src === './icons/icon-512-v2.png')).toBe(true);
    expect(manifest.icons.some((icon) => icon.src === './icons/icon-maskable-512-v2.png')).toBe(
      true,
    );

    const icoMagic = Buffer.from([0x00, 0x00, 0x01, 0x00]);
    const publicFaviconIco = resolve(publicDir, 'favicon.ico');
    const buildIconIco = resolve(process.cwd(), 'build', 'icon.ico');
    const buildIconPng = resolve(process.cwd(), 'build', 'icon.png');
    expect(existsSync(publicFaviconIco)).toBe(true);
    expect(existsSync(buildIconIco)).toBe(true);
    expect(existsSync(buildIconPng)).toBe(true);
    expect(readFileSync(publicFaviconIco).subarray(0, 4)).toEqual(icoMagic);
    expect(readFileSync(buildIconIco).subarray(0, 4)).toEqual(icoMagic);

    const electronBuilderYml = readFileSync(
      resolve(process.cwd(), 'electron-builder.yml'),
      'utf8',
    );
    expect(electronBuilderYml).toContain('icon: build/icon.ico');

    expect(existsSync(resolve(publicDir, 'icons/apple-touch-icon.png'))).toBe(true);
    expect(existsSync(resolve(publicDir, 'favicon.svg'))).toBe(true);
  });

  it('ships complete brand PNGs in brands/ and public/brands/ with valid PNG signatures', () => {
    const rootDir = process.cwd();
    const brandsDir = resolve(rootDir, 'brands');
    const publicBrandsDir = resolve(rootDir, 'public', 'brands');
    const publicIconsDir = resolve(rootDir, 'public', 'icons');
    const pngMagic = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

    const runtimeBrandFiles = [
      'logo-horizontal.png',
      'logo-mark.png',
      'landing-banner.png',
      'app-icon.png',
      'badge-ki-planung.png',
      'badge-fahrzeugsharing.png',
      'badge-fahrlehrer-entlastung.png',
    ];

    const sheetPath = resolve(brandsDir, 'fahrschulen-routepilot-brand-sheet.png');
    expect(existsSync(sheetPath)).toBe(true);
    expect(readFileSync(sheetPath).subarray(0, 8)).toEqual(pngMagic);

    for (const fname of runtimeBrandFiles) {
      const repoAsset = resolve(brandsDir, fname);
      const publicAsset = resolve(publicBrandsDir, fname);
      expect(existsSync(repoAsset)).toBe(true);
      expect(existsSync(publicAsset)).toBe(true);
      expect(readFileSync(repoAsset).subarray(0, 8)).toEqual(pngMagic);
      expect(readFileSync(publicAsset).subarray(0, 8)).toEqual(pngMagic);
    }

    for (const iconName of [
      'icon-192.png',
      'icon-512.png',
      'icon-maskable-512.png',
      'apple-touch-icon.png',
    ]) {
      const iconPath = resolve(publicIconsDir, iconName);
      expect(existsSync(iconPath)).toBe(true);
      expect(readFileSync(iconPath).subarray(0, 8)).toEqual(pngMagic);
    }
  });
});
