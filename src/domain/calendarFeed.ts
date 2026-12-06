import type { IcalFeedScope, IcalPrivacyMode } from '../types/api';

export const GOOGLE_CALENDAR_REFRESH_NOTICE =
  'Hinweis: Apple Kalender & Outlook aktualisieren mehrmals täglich; Google Calendar ruft externe Kalender-Abos systembedingt oft nur 1× täglich ab.';

export interface CalendarClientGuide {
  id: 'apple' | 'google' | 'outlook';
  title: string;
  steps: string;
}

export function toWebcalUrl(httpsUrl: string): string {
  const clean = httpsUrl.trim();
  if (!clean) return '';
  return clean.replace(/^https?:\/\//i, 'webcal://');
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
      steps: 'Einfach auf „Direkt in Kalender-App öffnen“ tippen (webcal://) und Abo bestätigen.',
    },
    {
      id: 'google',
      title: 'Google Calendar',
      steps: 'HTTPS-Link kopieren → Google Calendar am PC öffnen → Weitere Kalender (+) → „Per URL“ einfügen.',
    },
    {
      id: 'outlook',
      title: 'Outlook / Samsung Kalender',
      steps: 'webcal://-Button nutzen oder „Aus dem Web abonnieren“ wählen und HTTPS-Link einfügen.',
    },
  ];
}
