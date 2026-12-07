import { describe, expect, it } from 'vitest';
import {
  GOOGLE_CALENDAR_REFRESH_NOTICE,
  buildCalendarSubscribeLinks,
  buildGoogleCalendarSubscribeUrl,
  buildOutlookLiveSubscribeUrl,
  buildOutlookOfficeSubscribeUrl,
  detectCalendarPlatform,
  formatCalendarFeedLastAccessedDe,
  getCalendarFeedClientGuides,
  getCalendarFeedPrivacyLabel,
  getCalendarFeedScopeLabel,
  toWebcalUrl,
} from '../domain/calendarFeed';

describe('v2.13.0 frontend live calendar feed helpers', () => {
  it('converts https and http feed links to webcal:// URLs cleanly', () => {
    expect(
      toWebcalUrl(
        'https://instructorroutepilot-api.vs-net.uk/api/calendar/feed/abc123token.ics',
      ),
    ).toBe('webcal://instructorroutepilot-api.vs-net.uk/api/calendar/feed/abc123token.ics');

    expect(toWebcalUrl('  http://localhost:3000/api/calendar/feed/devtoken.ics  ')).toBe(
      'webcal://localhost:3000/api/calendar/feed/devtoken.ics',
    );
    expect(toWebcalUrl('')).toBe('');
  });

  it('provides the required honest Google Calendar refresh interval notice and client setup guides', () => {
    expect(GOOGLE_CALENDAR_REFRESH_NOTICE).toContain('Apple Kalender & Outlook');
    expect(GOOGLE_CALENDAR_REFRESH_NOTICE).toContain('Google Calendar');
    expect(GOOGLE_CALENDAR_REFRESH_NOTICE).toContain('1× täglich');

    const guides = getCalendarFeedClientGuides();
    expect(guides.map((g) => g.id)).toEqual(['apple', 'google', 'outlook']);
    expect(guides.every((g) => g.title.length > 0 && g.steps.length > 10)).toBe(true);
  });

  it('formats last-accessed timestamps and privacy/scope labels in German', () => {
    expect(formatCalendarFeedLastAccessedDe(null)).toBe('Noch nicht abgerufen');
    expect(formatCalendarFeedLastAccessedDe('invalid-date')).toBe('Noch nicht abgerufen');
    const formatted = formatCalendarFeedLastAccessedDe('2026-12-06T14:30:00.000Z');
    expect(formatted).toMatch(/\d{2}\.\d{2}\.2026/);

    expect(getCalendarFeedPrivacyLabel('full')).toContain('Vollständig');
    expect(getCalendarFeedPrivacyLabel('anonymized')).toContain('Anonymisiert');

    expect(getCalendarFeedScopeLabel('own')).toContain('Eigene');
    expect(getCalendarFeedScopeLabel('school')).toContain('Gesamte Fahrschule');
    expect(getCalendarFeedScopeLabel('instructor')).toContain('Fahrlehrer');
    expect(getCalendarFeedScopeLabel('branch')).toContain('Filiale');
  });

  it('detects client platforms accurately across Android, iOS/iPadOS, macOS, Windows and desktop browsers', () => {
    expect(
      detectCalendarPlatform(
        'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/126.0 Mobile Safari/537.36',
        5,
      ),
    ).toBe('android');
    expect(
      detectCalendarPlatform(
        'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 Safari/604.1',
        5,
      ),
    ).toBe('ios');
    expect(
      detectCalendarPlatform(
        'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Version/17.0 Safari/605.1.15',
        5,
      ),
    ).toBe('ios');
    expect(
      detectCalendarPlatform(
        'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/126.0.0.0 Safari/537.36',
        0,
      ),
    ).toBe('macos');
    expect(
      detectCalendarPlatform(
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/126.0.0.0 Safari/537.36',
        0,
      ),
    ).toBe('windows');
    expect(
      detectCalendarPlatform(
        'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/126.0.0.0 Safari/537.36',
        0,
      ),
    ).toBe('other');
  });

  it('builds encoded 1-click Google Calendar and Outlook Web/M365 subscription URLs', () => {
    const httpsUrl = 'https://instructorroutepilot-api.vs-net.uk/api/calendar/feed/abc123token.ics';
    const googleUrl = buildGoogleCalendarSubscribeUrl(httpsUrl);
    expect(googleUrl).toBe(
      `https://calendar.google.com/calendar/render?cid=${encodeURIComponent(
        'webcal://instructorroutepilot-api.vs-net.uk/api/calendar/feed/abc123token.ics',
      )}`,
    );

    const outlookLive = buildOutlookLiveSubscribeUrl(httpsUrl);
    expect(outlookLive).toContain('https://outlook.live.com/calendar/0/addfromweb?url=');
    expect(outlookLive).toContain(encodeURIComponent(httpsUrl));
    expect(outlookLive).toContain(encodeURIComponent('Fahrschulen RoutePilot'));

    const outlookOffice = buildOutlookOfficeSubscribeUrl(httpsUrl, 'Mein Fahrplan');
    expect(outlookOffice).toContain('https://outlook.office.com/calendar/0/addfromweb?url=');
    expect(outlookOffice).toContain(encodeURIComponent(httpsUrl));
    expect(outlookOffice).toContain(encodeURIComponent('Mein Fahrplan'));

    const all = buildCalendarSubscribeLinks(httpsUrl);
    expect(all.httpsUrl).toBe(httpsUrl);
    expect(all.webcalUrl).toBe('webcal://instructorroutepilot-api.vs-net.uk/api/calendar/feed/abc123token.ics');
    expect(all.googleUrl).toBe(googleUrl);
    expect(all.outlookLiveUrl).toBe(outlookLive);
    expect(buildGoogleCalendarSubscribeUrl('')).toBe('');
    expect(buildOutlookLiveSubscribeUrl('')).toBe('');
    expect(buildOutlookOfficeSubscribeUrl('')).toBe('');
  });
});
