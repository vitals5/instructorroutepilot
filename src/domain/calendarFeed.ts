import type { IcalFeedScope, IcalPrivacyMode } from '../types/api';

export const GOOGLE_CALENDAR_REFRESH_NOTICE =
  'Hinweis: Apple Kalender & Outlook aktualisieren mehrmals täglich; Google Calendar ruft externe Kalender-Abos systembedingt oft nur 1× täglich ab.';

export type CalendarClientPlatform = 'ios' | 'macos' | 'android' | 'windows' | 'other';

export interface CalendarClientGuide {
  id: 'apple' | 'google' | 'outlook';
  title: string;
  steps: string;
}

export interface CalendarSubscribeLinks {
  httpsUrl: string;
  webcalUrl: string;
  googleUrl: string;
  outlookLiveUrl: string;
  outlookOfficeUrl: string;
}

export function detectCalendarPlatform(
  userAgent?: string,
  maxTouchPoints?: number,
): CalendarClientPlatform {
  const ua =
    userAgent !== undefined
      ? userAgent
      : typeof navigator !== 'undefined'
        ? navigator.userAgent || ''
        : '';
  const touchPoints =
    maxTouchPoints !== undefined
      ? maxTouchPoints
      : typeof navigator !== 'undefined'
        ? navigator.maxTouchPoints || 0
        : 0;

  if (/android/i.test(ua)) return 'android';
  if (/iPhone|iPad|iPod/i.test(ua) || (/Macintosh/i.test(ua) && touchPoints > 1)) {
    return 'ios';
  }
  if (/Macintosh|Mac OS X/i.test(ua)) return 'macos';
  if (/Windows/i.test(ua)) return 'windows';
  return 'other';
}

export function toWebcalUrl(httpsUrl: string): string {
  const clean = httpsUrl.trim();
  if (!clean) return '';
  return clean.replace(/^https?:\/\//i, 'webcal://');
}

export function buildGoogleCalendarSubscribeUrl(feedUrl: string): string {
  const webcal = toWebcalUrl(feedUrl);
  if (!webcal) return '';
  return `https://calendar.google.com/calendar/render?cid=${encodeURIComponent(webcal)}`;
}

export function buildOutlookLiveSubscribeUrl(
  httpsUrl: string,
  calendarName = 'Fahrschulen RoutePilot',
): string {
  const clean = httpsUrl.trim();
  if (!clean) return '';
  return `https://outlook.live.com/calendar/0/addfromweb?url=${encodeURIComponent(clean)}&name=${encodeURIComponent(calendarName)}`;
}

export function buildOutlookOfficeSubscribeUrl(
  httpsUrl: string,
  calendarName = 'Fahrschulen RoutePilot',
): string {
  const clean = httpsUrl.trim();
  if (!clean) return '';
  return `https://outlook.office.com/calendar/0/addfromweb?url=${encodeURIComponent(clean)}&name=${encodeURIComponent(calendarName)}`;
}

export function buildCalendarSubscribeLinks(
  httpsUrl: string,
  webcalUrl?: string | null,
  calendarName = 'Fahrschulen RoutePilot',
): CalendarSubscribeLinks {
  const cleanHttps = httpsUrl.trim();
  const resolvedWebcal = webcalUrl?.trim() || toWebcalUrl(cleanHttps);
  return {
    httpsUrl: cleanHttps,
    webcalUrl: resolvedWebcal,
    googleUrl: buildGoogleCalendarSubscribeUrl(resolvedWebcal || cleanHttps),
    outlookLiveUrl: buildOutlookLiveSubscribeUrl(cleanHttps, calendarName),
    outlookOfficeUrl: buildOutlookOfficeSubscribeUrl(cleanHttps, calendarName),
  };
}

export function formatCalendarFeedLastAccessedDe(iso: string | null | undefined): string {
  if (!iso) return 'Noch nicht abgerufen';
  const parsed = new Date(iso);
  if (!Number.isFinite(parsed.getTime())) {
    return 'Noch nicht abgerufen';
  }
  try {
    return parsed.toLocaleString('de-DE', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return iso.slice(0, 16).replace('T', ' ');
  }
}

export function getCalendarFeedScopeLabel(scope: IcalFeedScope): string {
  switch (scope) {
    case 'school':
      return 'Gesamte Fahrschule (Büro-Übersicht)';
    case 'instructor':
      return 'Einzelner Fahrlehrer';
    case 'branch':
      return 'Bestimmte Filiale';
    case 'own':
    default:
      return 'Eigene Termine';
  }
}

export function getCalendarFeedPrivacyLabel(mode: IcalPrivacyMode): string {
  return mode === 'anonymized'
    ? 'Anonymisiert (ohne Schüler-Klarnamen & Privatadressen)'
    : 'Vollständig (Schülername, Thema, Fahrzeug, Abhol-/Zielort)';
}

export function getCalendarFeedClientGuides(): CalendarClientGuide[] {
  return [
    {
      id: 'apple',
      title: 'Apple Kalender (iOS / macOS)',
      steps: 'Auf „Apple / Kalender-App (webcal://)“ tippen und das Kalender-Abo direkt bestätigen.',
    },
    {
      id: 'google',
      title: 'Google Calendar (Android & Web)',
      steps: 'Direkt auf „Google Calendar“ klicken (1-Klick-Import) oder HTTPS-Link kopieren → Google Calendar (+) → „Per URL“ einfügen.',
    },
    {
      id: 'outlook',
      title: 'Outlook / Samsung Kalender',
      steps: '„Outlook Web“ / „M365“ per Klick öffnen oder HTTPS-Link kopieren und unter „Aus dem Web abonnieren“ einfügen.',
    },
  ];
}
