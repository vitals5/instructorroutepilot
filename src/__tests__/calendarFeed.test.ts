import { describe, expect, it } from 'vitest';
import {
  GOOGLE_CALENDAR_REFRESH_NOTICE,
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
});
