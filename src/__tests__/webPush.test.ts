import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  detectCurrentDeviceLabel,
  parseCalendarDeepLinkHash,
  parsePlannerDeepLinkHash,
  urlBase64ToUint8Array,
} from '../services/webPush';

describe('Frontend Web Push helpers, deep linking & SW handlers', () => {
  it('converts URL-safe base64 VAPID keys into 65-byte uncompressed EC point arrays', () => {
    // 65 bytes uncompressed EC key (0x04 + 64 bytes) encoded in URL-safe base64
    const rawBytes = new Uint8Array(65);
    rawBytes[0] = 0x04;
    for (let i = 1; i < 65; i += 1) rawBytes[i] = i;
    const b64url = Buffer.from(rawBytes)
      .toString('base64')
      .replace(/\+/g, '-')
      .replace(/\//g, '_')
      .replace(/=+$/, '');

    const decoded = urlBase64ToUint8Array(b64url);
    expect(decoded).toBeInstanceOf(Uint8Array);
    expect(decoded.length).toBe(65);
    expect(decoded[0]).toBe(0x04);
    expect(decoded[64]).toBe(64);
  });

  it('derives clean device labels from desktop and mobile User-Agent strings', () => {
    expect(
      detectCurrentDeviceLabel(
        'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36',
      ),
    ).toBe('Chrome auf Android');
    expect(
      detectCurrentDeviceLabel(
        'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15',
      ),
    ).toBe('Safari auf macOS');
    expect(
      detectCurrentDeviceLabel(
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:132.0) Gecko/20100101 Firefox/132.0',
      ),
    ).toBe('Firefox auf Windows');
  });

  it('parses notification click deep-link hashes into date, rideId, gapFiller, and instructorId', () => {
    expect(
      parseCalendarDeepLinkHash(
        '#/calendar?date=2026-12-05&rideId=ride-123&gapFiller=1&instructorId=inst-9',
      ),
    ).toEqual({
      date: '2026-12-05',
      rideId: 'ride-123',
      openGapFiller: true,
      instructorId: 'inst-9',
    });

    expect(parseCalendarDeepLinkHash('#/calendar?date=2026-12-06')).toEqual({
      date: '2026-12-06',
      rideId: null,
      openGapFiller: false,
      instructorId: null,
    });

    expect(parseCalendarDeepLinkHash('#/login')).toEqual({
      date: null,
      rideId: null,
      openGapFiller: false,
      instructorId: null,
    });

    expect(
      parsePlannerDeepLinkHash('#/planner?jobId=job-abc-123&instructorId=inst-7'),
    ).toEqual({
      isPlanner: true,
      jobId: 'job-abc-123',
      instructorId: 'inst-7',
    });

    expect(parsePlannerDeepLinkHash('#/planner')).toEqual({
      isPlanner: true,
      jobId: null,
      instructorId: null,
    });

    expect(parsePlannerDeepLinkHash('#/calendar?date=2026-12-06')).toEqual({
      isPlanner: false,
      jobId: null,
      instructorId: null,
    });
  });

  it('generates push & notificationclick listeners inside Vite service worker plugin', () => {
    const viteSrc = readFileSync(resolve(process.cwd(), 'vite.config.ts'), 'utf8');
    expect(viteSrc).toContain("self.addEventListener('push'");
    expect(viteSrc).toContain('self.registration.showNotification');
    expect(viteSrc).toContain("self.addEventListener('notificationclick'");
    expect(viteSrc).toContain('PUSH_NOTIFICATION_CLICK');
    expect(viteSrc).toContain("query.set('gapFiller', '1')");
  });
});
