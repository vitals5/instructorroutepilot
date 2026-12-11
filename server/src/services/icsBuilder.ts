import type { RideCategory, SupportedLanguage } from '../types.js';
import { minutesToTime, normalizePgTime, timeToMinutes } from './dateUtils.js';
import {
  getEmailBundle,
  normalizeSupportedLanguage,
  translateLessonTopic,
  translateRideCategory,
} from './i18n.js';

export interface SingleLessonIcsParams {
  lessonId: string;
  lessonDate: string;
  startTime: string;
  endTime?: string;
  durationMin: number;
  category?: RideCategory;
  categoryLabel: string;
  lessonTopic?: string | null;
  lessonTopicI18nKey?: string | null;
  language?: SupportedLanguage;
  vehicleLabel: string;
  studentName: string;
  instructorName: string;
  pickupLabel: string;
  pickupAddress: string;
  dropoffLabel: string;
  dropoffAddress: string;
  buddyFirstName?: string | null;
  now?: Date;
}

export interface GeneratedIcsAttachment {
  filename: string;
  content: string;
  contentType: string;
}

export const BERLIN_VTIMEZONE_LINES = [
  'BEGIN:VTIMEZONE',
  'TZID:Europe/Berlin',
  'X-LIC-LOCATION:Europe/Berlin',
  'BEGIN:DAYLIGHT',
  'TZOFFSETFROM:+0100',
  'TZOFFSETTO:+0200',
  'TZNAME:CEST',
  'DTSTART:19700329T020000',
  'RRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=-1SU',
  'END:DAYLIGHT',
  'BEGIN:STANDARD',
  'TZOFFSETFROM:+0200',
  'TZOFFSETTO:+0100',
  'TZNAME:CET',
  'DTSTART:19701025T030000',
  'RRULE:FREQ=YEARLY;BYMONTH=10;BYDAY=-1SU',
  'END:STANDARD',
  'END:VTIMEZONE',
];

export function escapeIcsText(value: string): string {
  return value
    .replace(/\\/g, '\\\\')
    .replace(/\r?\n/g, '\\n')
    .replace(/,/g, '\\,')
    .replace(/;/g, '\\;');
}

export function toBerlinIcsLocalStamp(dateIso: string, hhmm: string): string {
  return `${dateIso.replace(/-/g, '')}T${normalizePgTime(hhmm).replace(':', '')}00`;
}

export function toUtcDtstamp(date: Date): string {
  return date.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');
}

export function formatLocationDisplay(label: string, address: string): string {
  const cleanLabel = label.trim();
  const cleanAddr = address.trim();
  if (cleanLabel && cleanAddr) {
    return `${cleanLabel} (${cleanAddr})`;
  }
  return cleanAddr || cleanLabel || 'Nach Vereinbarung';
}

/**
 * Folds a single RFC 5545 content line at max 75 UTF-8 octets without splitting
 * multi-byte UTF-8 sequences. Continuation lines start with a single space.
 */
export function foldIcsLine(line: string): string {
  if (Buffer.byteLength(line, 'utf8') <= 75) {
    return line;
  }
  const folded: string[] = [];
  let current = '';
  let currentBytes = 0;

  for (const ch of line) {
    const chBytes = Buffer.byteLength(ch, 'utf8');
    if (currentBytes + chBytes > 75 && current.length > 0) {
      folded.push(current);
      current = ` ${ch}`;
      currentBytes = 1 + chBytes;
    } else {
      current += ch;
      currentBytes += chBytes;
    }
  }

  if (current.length > 0) {
    folded.push(current);
  }
  return folded.join('\r\n');
}

export function buildSingleLessonIcs(params: SingleLessonIcsParams): GeneratedIcsAttachment {
  const durationMin = Math.max(15, Number(params.durationMin) || 45);
  const startClean = normalizePgTime(params.startTime?.trim() || '09:00');
  const endClean =
    params.endTime && /^\d{2}:\d{2}/.test(params.endTime.trim())
      ? normalizePgTime(params.endTime.trim())
      : minutesToTime(timeToMinutes(startClean) + durationMin);

  const dtStart = toBerlinIcsLocalStamp(params.lessonDate, startClean);
  const dtEnd = toBerlinIcsLocalStamp(params.lessonDate, endClean);
  const dtStamp = toUtcDtstamp(params.now ?? new Date());

  const lang = normalizeSupportedLanguage(params.language);
  const b = getEmailBundle(lang);
  const effectiveCategoryLabel =
    lang !== 'de' && params.category
      ? translateRideCategory(params.category, lang)
      : params.categoryLabel;
  const rawTopic = params.lessonTopic?.trim() || '';
  const cleanTopic =
    rawTopic && lang !== 'de'
      ? (translateLessonTopic(rawTopic, lang, params.lessonTopicI18nKey) ?? rawTopic)
      : rawTopic;
  const summary = cleanTopic
    ? `${b.icsSummaryPrefix} (${effectiveCategoryLabel}: ${cleanTopic}) · ${params.instructorName}`
    : `${b.icsSummaryPrefix} (${effectiveCategoryLabel}) · ${params.instructorName}`;
  const location =
    params.pickupAddress.trim() || params.pickupLabel.trim() || b.icsLocationFallback;
  const pickupDisplay = formatLocationDisplay(params.pickupLabel, params.pickupAddress);
  const dropoffDisplay = formatLocationDisplay(params.dropoffLabel, params.dropoffAddress);
  const pickupShort = params.pickupLabel.trim() || params.pickupAddress.trim() || b.icsPickupShort;
  const dropoffShort = params.dropoffLabel.trim() || params.dropoffAddress.trim() || b.icsEndShort;
  const isOneWay =
    pickupDisplay.toLowerCase() !== dropoffDisplay.toLowerCase() ||
    pickupShort.toLowerCase() !== dropoffShort.toLowerCase();

  const descriptionLines = [
    `${b.icsStudent}: ${params.studentName}`,
    `${b.icsInstructor}: ${params.instructorName}`,
    `${b.icsCategory}: ${effectiveCategoryLabel}`,
    ...(cleanTopic ? [`${b.icsTopic}: ${cleanTopic}`] : []),
    `${b.icsVehicle}: ${params.vehicleLabel}`,
    `${b.icsDuration}: ${durationMin} ${b.minUnit}`,
    ...(isOneWay ? [`${b.icsOneWay}: ${pickupShort} | ${b.icsEndShort}: ${dropoffShort}`] : []),
    `${b.icsPickup}: ${pickupDisplay}`,
    `${b.icsDropoff}: ${dropoffDisplay}`,
    ...(params.buddyFirstName?.trim()
      ? [`${b.icsBuddy} ${params.buddyFirstName.trim()}`]
      : []),
  ];

  const rawLines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    `PRODID:-//Fahrschulen RoutePilot//Driving School Scheduler//${lang.toUpperCase()}`,
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    `X-WR-CALNAME:${b.icsCalendarName}`,
    'X-WR-TIMEZONE:Europe/Berlin',
    ...BERLIN_VTIMEZONE_LINES,
    'BEGIN:VEVENT',
    `UID:${params.lessonId}@instructorroutepilot.local`,
    `DTSTAMP:${dtStamp}`,
    `DTSTART;TZID=Europe/Berlin:${dtStart}`,
    `DTEND;TZID=Europe/Berlin:${dtEnd}`,
    `SUMMARY:${escapeIcsText(summary)}`,
    `LOCATION:${escapeIcsText(location)}`,
    `DESCRIPTION:${escapeIcsText(descriptionLines.join('\n'))}`,
    'STATUS:CONFIRMED',
    'BEGIN:VALARM',
    'ACTION:DISPLAY',
    'TRIGGER:-PT60M',
    `DESCRIPTION:${escapeIcsText(b.icsValarmDesc)}`,
    'END:VALARM',
    'END:VEVENT',
    'END:VCALENDAR',
  ];

  const content = `${rawLines.map(foldIcsLine).join('\r\n')}\r\n`;
  const filename = `fahrstunde-${params.lessonDate}-${startClean.replace(':', '')}.ics`;

  return {
    filename,
    content,
    contentType: 'text/calendar; charset=utf-8; method=PUBLISH',
  };
}

/**
 * Generates a single multi-event `.ics` calendar file for bundled weekly-plan notifications.
 */
export function buildMultiLessonIcs(
  lessons: SingleLessonIcsParams[],
  calendarName = 'Fahrschulen RoutePilot Wochenplan',
): GeneratedIcsAttachment {
  const dtStamp = toUtcDtstamp(lessons[0]?.now ?? new Date());
  const rawLines: string[] = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Fahrschulen RoutePilot//Driving School Scheduler//DE',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    `X-WR-CALNAME:${escapeIcsText(calendarName)}`,
    'X-WR-TIMEZONE:Europe/Berlin',
    ...BERLIN_VTIMEZONE_LINES,
  ];

  for (const params of lessons) {
    const durationMin = Math.max(15, Number(params.durationMin) || 45);
    const startClean = normalizePgTime(params.startTime?.trim() || '09:00');
    const endClean =
      params.endTime && /^\d{2}:\d{2}/.test(params.endTime.trim())
        ? normalizePgTime(params.endTime.trim())
        : minutesToTime(timeToMinutes(startClean) + durationMin);
    const dtStart = toBerlinIcsLocalStamp(params.lessonDate, startClean);
    const dtEnd = toBerlinIcsLocalStamp(params.lessonDate, endClean);
    const cleanTopic = params.lessonTopic?.trim() || '';
    const summary = cleanTopic
      ? `Fahrstunde (${params.categoryLabel}: ${cleanTopic}) · ${params.instructorName}`
      : `Fahrstunde (${params.categoryLabel}) · ${params.instructorName}`;
    const location =
      params.pickupAddress.trim() || params.pickupLabel.trim() || 'Treffpunkt laut Fahrschule';
    const pickupDisplay = formatLocationDisplay(params.pickupLabel, params.pickupAddress);
    const dropoffDisplay = formatLocationDisplay(params.dropoffLabel, params.dropoffAddress);
    const pickupShort = params.pickupLabel.trim() || params.pickupAddress.trim() || 'Abholort';
    const dropoffShort = params.dropoffLabel.trim() || params.dropoffAddress.trim() || 'Zielort';
    const isOneWay =
      pickupDisplay.toLowerCase() !== dropoffDisplay.toLowerCase() ||
      pickupShort.toLowerCase() !== dropoffShort.toLowerCase();

    const descriptionLines = [
      `Schüler: ${params.studentName}`,
      `Fahrlehrer: ${params.instructorName}`,
      `Ausbildungsart: ${params.categoryLabel}`,
      ...(cleanTopic ? [`Thema: ${cleanTopic}`] : []),
      `Fahrzeug: ${params.vehicleLabel}`,
      `Dauer: ${durationMin} Min.`,
      ...(isOneWay ? [`Abholung: ${pickupShort} | Ende: ${dropoffShort}`] : []),
      `Abholort: ${pickupDisplay}`,
      `Absetzort: ${dropoffDisplay}`,
      ...(params.buddyFirstName?.trim()
        ? [`Fahrgemeinschaft: Direkte Übergabe mit ${params.buddyFirstName.trim()}`]
        : []),
    ];

    rawLines.push(
      'BEGIN:VEVENT',
      `UID:ride-${params.lessonId}@fahrschulen-routepilot.de`,
      `DTSTAMP:${dtStamp}`,
      `DTSTART;TZID=Europe/Berlin:${dtStart}`,
      `DTEND;TZID=Europe/Berlin:${dtEnd}`,
      `SUMMARY:${escapeIcsText(summary)}`,
      `LOCATION:${escapeIcsText(location)}`,
      `DESCRIPTION:${escapeIcsText(descriptionLines.join('\n'))}`,
      'STATUS:CONFIRMED',
      'BEGIN:VALARM',
      'ACTION:DISPLAY',
      'TRIGGER:-PT60M',
      'DESCRIPTION:Erinnerung: Fahrstunde in 60 Minuten',
      'END:VALARM',
      'END:VEVENT',
    );
  }

  rawLines.push('END:VCALENDAR');
  const content = `${rawLines.map(foldIcsLine).join('\r\n')}\r\n`;
  const firstDate = lessons[0]?.lessonDate || 'plan';
  return {
    filename: `wochenplan-${firstDate}.ics`,
    content,
    contentType: 'text/calendar; charset=utf-8; method=PUBLISH',
  };
}
