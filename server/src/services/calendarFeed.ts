import type { FastifyRequest } from 'fastify';
import { getPool } from '../db.js';
import type {
  CalendarFeedSettingsDto,
  IcalFeedScope,
  IcalPrivacyMode,
  LessonLocationType,
  LessonStatus,
  LicenseClass,
  PracticalExamStatus,
  RideCategory,
  ScheduleTimeBlockCategory,
  StudentStatus,
  TrainingStatus,
  UserRole,
} from '../types.js';
import { addDays, minutesToTime, normalizePgTime, timeToMinutes } from './dateUtils.js';
import {
  BERLIN_VTIMEZONE_LINES,
  escapeIcsText,
  foldIcsLine,
  formatLocationDisplay,
  toBerlinIcsLocalStamp,
  toUtcDtstamp,
} from './icsBuilder.js';
import { getBerlinTodayIso } from './lessonStatus.js';
import { isDispatcherRole, isSchoolAdminRole, isSchoolStaffRole, isStudentRole } from './roles.js';
import { SCHEDULE_TIME_BLOCK_CATEGORY_LABELS } from './scheduleTimeBlocks.js';
import { isRideActiveStatus, LICENSE_CLASS_LABELS, RIDE_CATEGORY_LABELS } from './trainingRules.js';

export const ICAL_WINDOW_DAYS_PAST = 14;
export const ICAL_WINDOW_DAYS_FUTURE = 180;
export const ICAL_CANCELLED_GRACE_HOURS = 48;
export const ICAL_ARCHIVED_STUDENT_GRACE_DAYS = 30;
export const ICAL_UID_DOMAIN = 'fahrschulen-routepilot.de';
export const ICAL_TOKEN_FILE_RE = /^([A-Za-z0-9_-]{32,128})\.ics$/;

const DEFAULT_PUBLIC_API_URL = 'https://instructorroutepilot-api.vs-net.uk';
const DEFAULT_FRONTEND_URL = 'https://instructorroutepilot.vs-net.uk';
const SAFE_HOST_HEADER_RE = /^[a-zA-Z0-9.-]+(:\d{1,5})?$/;

const SHORT_CATEGORY_LABELS: Record<RideCategory, string> = {
  regular: 'Standard',
  overland: 'Überland',
  highway: 'Autobahn',
  night: 'Nacht',
  special_class: 'Sonderfahrt',
  practical_exam: 'Prüfung',
};

export interface CalendarFeedUserRow {
  id: string;
  role: UserRole;
  full_name: string;
  school_id: string | null;
  school_name: string | null;
  school_street?: string | null;
  school_postal_code?: string | null;
  school_city?: string | null;
  instructor_id: string | null;
  primary_instructor_id?: string | null;
  is_active: boolean;
  email_verified: boolean;
  admin_approved: boolean;
  student_status?: StudentStatus | null;
  training_status?: TrainingStatus | null;
  practical_exam_status?: PracticalExamStatus | null;
  practical_exam_visible_to_student?: boolean | null;
  archived_at?: Date | string | null;
  updated_at?: Date | string | null;
  home_street?: string | null;
  home_postal_code?: string | null;
  home_city?: string | null;
  ical_feed_enabled: boolean;
  ical_feed_token: string | null;
  ical_privacy_mode: IcalPrivacyMode;
  ical_feed_last_accessed_at: Date | string | null;
  ical_feed_scope: IcalFeedScope;
  ical_feed_instructor_id: string | null;
  ical_feed_branch_id: string | null;
  min_cancel_notice_hours?: number | null;
}

export interface CalendarFeedRideRecord {
  id: string;
  lessonDate: string;
  startTime: string;
  endTime: string;
  durationMin: number;
  category: RideCategory;
  lessonTopic: string | null;
  status: LessonStatus;
  cancellationReason: string | null;
  cancelledAt: Date | string | null;
  createdAt: Date | string | null;
  updatedAt: Date | string | null;
  icalSequence: number;
  instructorId: string;
  instructorName: string;
  studentId: string;
  studentName: string;
  studentLicenseClass: LicenseClass;
  vehicleCode: string | null;
  vehicleLabel: string | null;
  secondaryVehicleCode: string | null;
  secondaryVehicleLabel: string | null;
  transmission: string;
  pickupType: LessonLocationType | string;
  pickupLabel: string;
  pickupAddress: string;
  dropoffType: LessonLocationType | string;
  dropoffLabel: string;
  dropoffAddress: string;
  isWarmUp: boolean;
  examSessionId: string | null;
  examLocationLabel: string | null;
  examLocationAddress: string | null;
  minCancelNoticeHours?: number | null;
  practicalExamVisibleToStudent?: boolean | null;
  buddyFirstName?: string | null;
}

export interface CalendarFeedBlockRecord {
  id: string;
  title: string;
  blockCategory: ScheduleTimeBlockCategory;
  blockDate: string;
  startTime: string;
  endTime: string;
  bufferBeforeMin: number;
  bufferAfterMin: number;
  instructorId: string | null;
  instructorName: string | null;
  branchId: string | null;
  branchName: string | null;
  branchAddress: string | null;
  createdAt: Date | string | null;
  updatedAt: Date | string | null;
  icalSequence: number;
}

export interface StudentLocationAllowlist {
  safeAddresses: Set<string>;
  safeLabels: Set<string>;
  safeHomeLabels: Set<string>;
}

function normalizeLocationKey(value: string | null | undefined): string {
  return String(value ?? '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');
}

function buildSingleLineAddress(
  street: string | null | undefined,
  postalCode: string | null | undefined,
  city: string | null | undefined,
): string {
  const s = String(street ?? '').trim();
  const cityPart = [String(postalCode ?? '').trim(), String(city ?? '').trim()]
    .filter(Boolean)
    .join(' ');
  return [s, cityPart].filter(Boolean).join(', ');
}

function firstHeaderToken(val: string | string[] | undefined): string {
  const raw = Array.isArray(val) ? val[0] : val;
  if (!raw || typeof raw !== 'string') return '';
  return raw.split(',')[0]?.trim() ?? '';
}

export function resolvePublicApiBaseUrl(request?: FastifyRequest): string {
  const envUrl = process.env.PUBLIC_API_URL?.trim();
  if (envUrl) {
    return envUrl.replace(/\/+$/, '');
  }
  if (request) {
    const rawHost =
      firstHeaderToken(request.headers['x-forwarded-host']) ||
      firstHeaderToken(request.headers.host);
    if (
      rawHost &&
      rawHost.toLowerCase() !== 'localhost:80' &&
      SAFE_HOST_HEADER_RE.test(rawHost)
    ) {
      const lowerHost = rawHost.toLowerCase();
      const isLocalHost =
        lowerHost === 'localhost' ||
        lowerHost.startsWith('localhost:') ||
        lowerHost === '127.0.0.1' ||
        lowerHost.startsWith('127.0.0.1:');
      if (!(isLocalHost && process.env.NODE_ENV === 'production')) {
        const rawProto = firstHeaderToken(request.headers['x-forwarded-proto']).toLowerCase();
        const proto = isLocalHost && rawProto !== 'https' ? 'http' : 'https';
        return `${proto}://${rawHost}`.replace(/\/+$/, '');
      }
    }
  }
  return DEFAULT_PUBLIC_API_URL;
}

export function buildCalendarFeedUrls(
  token: string | null | undefined,
  apiBaseUrl: string,
): { httpsUrl: string | null; webcalUrl: string | null } {
  const cleanToken = String(token ?? '').trim();
  if (!cleanToken) {
    return { httpsUrl: null, webcalUrl: null };
  }
  const cleanBase = (apiBaseUrl.trim() || DEFAULT_PUBLIC_API_URL).replace(/\/+$/, '');
  const httpsUrl = `${cleanBase}/api/calendar/feed/${cleanToken}.ics`;
  const webcalUrl = httpsUrl.replace(/^https?:\/\//i, 'webcal://');
  return { httpsUrl, webcalUrl };
}

export function isStudentAccountArchivedOrPassed(
  user: Pick<
    CalendarFeedUserRow,
    'role' | 'training_status' | 'practical_exam_status' | 'student_status'
  >,
): boolean {
  if (user.role !== 'student') return false;
  if (user.training_status === 'passed' || user.training_status === 'archived') {
    return true;
  }
  if (user.practical_exam_status === 'passed') {
    return true;
  }
  return user.student_status === 'completed';
}

export function isArchivedStudentPastFeedGracePeriod(
  user: Pick<
    CalendarFeedUserRow,
    | 'role'
    | 'training_status'
    | 'practical_exam_status'
    | 'student_status'
    | 'archived_at'
    | 'updated_at'
  >,
  now: Date = new Date(),
  graceDays = ICAL_ARCHIVED_STUDENT_GRACE_DAYS,
): boolean {
  if (!isStudentAccountArchivedOrPassed(user)) return false;
  const refRaw = user.archived_at ?? user.updated_at;
  if (!refRaw) return false;
  const refMs = refRaw instanceof Date ? refRaw.getTime() : new Date(refRaw).getTime();
  if (!Number.isFinite(refMs)) return false;
  return now.getTime() - refMs > graceDays * 24 * 60 * 60 * 1000;
}

export function normalizeEffectiveScopeForUser(
  role: UserRole,
  storedScope: IcalFeedScope | null | undefined,
): IcalFeedScope {
  if (isDispatcherRole(role)) {
    return !storedScope || storedScope === 'own' ? 'school' : storedScope;
  }
  if (isSchoolAdminRole(role)) {
    return storedScope || 'own';
  }
  return 'own';
}

export function sanitizeLocationForStudent(
  params: {
    type: string;
    label: string;
    address: string;
  },
  allowlist: StudentLocationAllowlist,
): { label: string; address: string; display: string } {
  const cleanLabel = params.label.trim();
  const cleanAddr = params.address.trim();

  if (params.type === 'handoff') {
    const normLabel = normalizeLocationKey(cleanLabel);
    const normAddr = normalizeLocationKey(cleanAddr);
    const isForeignWohnort =
      normLabel.startsWith('wohnort ') && !allowlist.safeHomeLabels.has(normLabel);
    const addrSafe = normAddr !== '' && allowlist.safeAddresses.has(normAddr);
    const labelSafe = normLabel !== '' && allowlist.safeLabels.has(normLabel);
    const safeMatch = addrSafe || (normAddr === '' && labelSafe);
    if (isForeignWohnort || !safeMatch) {
      return {
        label: 'Übergabeort',
        address: '',
        display: 'Übergabeort (Treffpunkt laut Fahrlehrer)',
      };
    }
  }

  return {
    label: cleanLabel,
    address: cleanAddr,
    display: formatLocationDisplay(cleanLabel, cleanAddr),
  };
}

function toValidDate(val: Date | string | null | undefined, fallback: Date): Date {
  if (!val) return fallback;
  const dt = val instanceof Date ? val : new Date(val);
  return Number.isFinite(dt.getTime()) ? dt : fallback;
}

function resolveEndTimeSafe(startTime: string, endTime: string, durationMin: number): {
  startClean: string;
  endClean: string;
} {
  const startClean = normalizePgTime(startTime?.trim() || '09:00');
  const startMin = timeToMinutes(startClean);
  const candidateEnd =
    endTime && /^\d{2}:\d{2}/.test(endTime.trim()) ? normalizePgTime(endTime.trim()) : '';
  const candidateEndMin = candidateEnd ? timeToMinutes(candidateEnd) : -1;
  if (candidateEnd && candidateEndMin > startMin) {
    return { startClean, endClean: candidateEnd };
  }
  const safeDuration = Math.max(15, Number(durationMin) || 45);
  return {
    startClean,
    endClean: minutesToTime(Math.min(23 * 60 + 59, startMin + safeDuration)),
  };
}

function formatVehicleDisplay(ride: CalendarFeedRideRecord): string {
  const primary =
    ride.vehicleLabel?.trim() ||
    ride.vehicleCode?.trim() ||
    (ride.transmission === 'automatic'
      ? 'Automatik-Fahrzeug'
      : ride.transmission === 'mixed'
        ? 'Kombination'
        : ride.transmission === 'none'
          ? 'Fahrzeug'
          : 'Schaltwagen');
  const primaryWithCode =
    ride.vehicleLabel?.trim() &&
    ride.vehicleCode?.trim() &&
    !ride.vehicleLabel.toLowerCase().includes(ride.vehicleCode.toLowerCase())
      ? `${ride.vehicleCode.trim()} (${ride.vehicleLabel.trim()})`
      : primary;

  if (ride.secondaryVehicleCode?.trim() || ride.secondaryVehicleLabel?.trim()) {
    const sec = ride.secondaryVehicleLabel?.trim() || ride.secondaryVehicleCode?.trim() || '';
    return `${primaryWithCode} + ${sec}`;
  }
  return primaryWithCode;
}

function formatShortVehicleCode(ride: CalendarFeedRideRecord): string {
  const base =
    ride.vehicleCode?.trim() ||
    ride.vehicleLabel?.trim() ||
    (ride.transmission === 'automatic' ? 'Automatik' : 'Schalter');
  const sec = ride.secondaryVehicleCode?.trim();
  return sec ? `${base} + ${sec}` : base;
}

function formatShortPersonName(fullName: string): string {
  const parts = fullName.trim().split(/\s+/).filter(Boolean);
  if (parts.length <= 1) return parts[0] || 'Fahrlehrer';
  return `${parts[0]} ${parts[parts.length - 1][0]}.`;
}

function buildCalendarMetadata(params: {
  role: UserRole;
  scope: IcalFeedScope;
  schoolName: string;
  userFullName: string;
  filterInstructorName?: string | null;
  filterBranchName?: string | null;
}): { calName: string; calDesc: string } {
  const school = params.schoolName.trim() || 'Fahrschule';
  if (isStudentRole(params.role)) {
    return {
      calName: `RoutePilot (${school})`,
      calDesc: `Persönlicher Fahrstunden-Kalender für ${params.userFullName}`,
    };
  }
  if (params.scope === 'school') {
    return {
      calName: `RoutePilot Büro (${school})`,
      calDesc: `Gesamtkalender aller Fahrlehrer und Zeitblöcke der Fahrschule ${school}`,
    };
  }
  if (params.scope === 'branch') {
    const branchLabel = params.filterBranchName?.trim() || 'Filiale';
    return {
      calName: `RoutePilot Filiale (${branchLabel})`,
      calDesc: `Kalender-Feed für Filiale ${branchLabel} (${school})`,
    };
  }
  if (params.scope === 'instructor') {
    const instLabel = params.filterInstructorName?.trim() || params.userFullName;
    return {
      calName: `RoutePilot (${instLabel})`,
      calDesc: `Kalender-Feed für Fahrlehrer ${instLabel} (${school})`,
    };
  }
  return {
    calName: `RoutePilot Kalender (${params.userFullName})`,
    calDesc: `Persönlicher Fahrlehrer-Kalender für ${params.userFullName} (${school})`,
  };
}

export function shouldIncludeCancelledRideInFeed(
  ride: Pick<CalendarFeedRideRecord, 'status' | 'cancelledAt' | 'updatedAt'>,
  now: Date,
  graceHours = ICAL_CANCELLED_GRACE_HOURS,
): boolean {
  if (isRideActiveStatus(ride.status)) {
    return true;
  }
  const ref = ride.cancelledAt ?? ride.updatedAt;
  if (!ref) {
    return false;
  }
  const refMs = ref instanceof Date ? ref.getTime() : new Date(ref).getTime();
  if (!Number.isFinite(refMs)) {
    return false;
  }
  const ageMs = now.getTime() - refMs;
  return ageMs <= graceHours * 60 * 60 * 1000;
}

export interface BuildLiveCalendarIcsParams {
  role: UserRole;
  userFullName: string;
  schoolName: string;
  schoolAddress?: string | null;
  privacyMode: IcalPrivacyMode;
  scope: IcalFeedScope;
  filterInstructorName?: string | null;
  filterBranchName?: string | null;
  studentLocationAllowlist?: StudentLocationAllowlist;
  defaultMinCancelNoticeHours?: number;
  rides: CalendarFeedRideRecord[];
  timeBlocks: CalendarFeedBlockRecord[];
  now?: Date;
}

/**
 * Generates a full RFC 5545 compliant iCalendar stream (`text/calendar; charset=utf-8`)
 * tailored to the subscriber's role, office filter scope, and GDPR privacy mode.
 */
export function buildLiveCalendarIcs(params: BuildLiveCalendarIcsParams): string {
  const now = params.now ?? new Date();
  const dtStamp = toUtcDtstamp(now);
  const frontendUrl = (process.env.FRONTEND_URL?.trim() || DEFAULT_FRONTEND_URL).replace(
    /\/+$/,
    '',
  );
  const isStudent = isStudentRole(params.role);
  const isAnonymized = !isStudent && params.privacyMode === 'anonymized';
  const isMultiInstructorOfficeFeed =
    !isStudent && (params.scope === 'school' || params.scope === 'branch');
  const allowlist: StudentLocationAllowlist = params.studentLocationAllowlist ?? {
    safeAddresses: new Set(),
    safeLabels: new Set(),
    safeHomeLabels: new Set(),
  };

  const { calName, calDesc } = buildCalendarMetadata({
    role: params.role,
    scope: params.scope,
    schoolName: params.schoolName,
    userFullName: params.userFullName,
    filterInstructorName: params.filterInstructorName,
    filterBranchName: params.filterBranchName,
  });

  const lines: string[] = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Fahrschulen RoutePilot//Live Calendar Feed//DE',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    `X-WR-CALNAME:${escapeIcsText(calName)}`,
    `X-WR-CALDESC:${escapeIcsText(calDesc)}`,
    'X-WR-TIMEZONE:Europe/Berlin',
    'REFRESH-INTERVAL;VALUE=DURATION:PT1H',
    'X-PUBLISHED-TTL:PT1H',
    ...BERLIN_VTIMEZONE_LINES,
  ];

  for (const ride of params.rides) {
    if (isStudent && ride.category === 'practical_exam' && ride.practicalExamVisibleToStudent === false) {
      continue;
    }
    if (!shouldIncludeCancelledRideInFeed(ride, now, ICAL_CANCELLED_GRACE_HOURS)) {
      continue;
    }

    const isCancelled = !isRideActiveStatus(ride.status);
    const { startClean, endClean } = resolveEndTimeSafe(
      ride.startTime,
      ride.endTime,
      ride.durationMin,
    );
    const dtStart = toBerlinIcsLocalStamp(ride.lessonDate, startClean);
    const dtEnd = toBerlinIcsLocalStamp(ride.lessonDate, endClean);
    const lastModified = toUtcDtstamp(
      toValidDate(ride.updatedAt ?? ride.cancelledAt ?? ride.createdAt, now),
    );
    const sequence = isCancelled ? Math.max(1, Number(ride.icalSequence) || 0) : Math.max(0, Number(ride.icalSequence) || 0);
    const statusProp = isCancelled
      ? 'STATUS:CANCELLED'
      : ride.status === 'draft'
        ? 'STATUS:TENTATIVE'
        : 'STATUS:CONFIRMED';
    const categoryLabel = RIDE_CATEGORY_LABELS[ride.category] ?? 'Fahrstunde';
    const shortCat = SHORT_CATEGORY_LABELS[ride.category] ?? 'Standard';
    const cleanTopic = ride.lessonTopic?.trim() || '';
    const vehicleDisplay = formatVehicleDisplay(ride);
    const shortVehicle = formatShortVehicleCode(ride);

    let summary = '';
    let location = '';
    let descriptionLines: string[] = [];

    if (isStudent) {
      const pickupSanitized = sanitizeLocationForStudent(
        {
          type: ride.pickupType,
          label: ride.pickupLabel,
          address: ride.pickupAddress,
        },
        allowlist,
      );
      const dropoffSanitized = sanitizeLocationForStudent(
        {
          type: ride.dropoffType,
          label: ride.dropoffLabel,
          address: ride.dropoffAddress,
        },
        allowlist,
      );

      if (ride.category === 'practical_exam') {
        summary = 'Praktische Prüfung (TÜV/DEKRA)';
      } else if (ride.isWarmUp) {
        summary = cleanTopic
          ? `Aufwärm-Fahrstunde vor Prüfung (${cleanTopic}) – RoutePilot`
          : 'Aufwärm-Fahrstunde vor Prüfung – RoutePilot';
      } else {
        const baseCat =
          ride.category === 'regular' ? 'Fahrstunde' : `Fahrstunde (${shortCat})`;
        summary = cleanTopic
          ? `${baseCat} · ${cleanTopic} – RoutePilot`
          : `${baseCat} – RoutePilot`;
      }

      if (ride.category === 'practical_exam' && (ride.examLocationAddress || ride.examLocationLabel)) {
        location = formatLocationDisplay(
          ride.examLocationLabel || 'Prüfungszentrum',
          ride.examLocationAddress || '',
        );
      } else {
        location = pickupSanitized.display;
      }

      const noticeHours = Number(
        ride.minCancelNoticeHours ?? params.defaultMinCancelNoticeHours ?? 24,
      );
      const isDifferentDropoff =
        dropoffSanitized.display.toLowerCase() !== pickupSanitized.display.toLowerCase();

      descriptionLines = [
        `Fahrlehrer: ${ride.instructorName || 'Laut Fahrschule'}`,
        `Fahrzeug: ${vehicleDisplay}`,
        `Ausbildungsart: ${categoryLabel}`,
        ...(cleanTopic ? [`Thema: ${cleanTopic}`] : []),
        `Dauer: ${ride.durationMin} Min.`,
        `Abholort: ${pickupSanitized.display}`,
        ...(isDifferentDropoff ? [`Absetzort: ${dropoffSanitized.display}`] : []),
        ...(ride.buddyFirstName?.trim()
          ? [`Fahrgemeinschaft: Direkte Übergabe mit ${ride.buddyFirstName.trim()}`]
          : []),
        ...(isCancelled && ride.cancellationReason?.trim()
          ? [`Absagegrund: ${ride.cancellationReason.trim()}`]
          : []),
        `Storno-Frist: Absagen bitte spätestens ${noticeHours} Std. vor Termin über das Schüler-Portal (${frontendUrl}).`,
      ];
    } else if (isAnonymized) {
      const officePrefix = isMultiInstructorOfficeFeed
        ? `[${formatShortPersonName(ride.instructorName)}] `
        : '';

      if (ride.category === 'practical_exam') {
        summary = `${officePrefix}Praktische Prüfung (TÜV/DEKRA) – Fahrzeug ${shortVehicle}`;
      } else if (ride.isWarmUp) {
        summary = `${officePrefix}Aufwärm-Fahrstunde – Fahrzeug ${shortVehicle}`;
      } else {
        summary = `${officePrefix}Fahrstunde (${shortCat}) – Fahrzeug ${shortVehicle}`;
      }

      if (ride.category === 'practical_exam' && ride.examLocationLabel?.trim()) {
        location = ride.examLocationLabel.trim();
      } else if (
        (ride.pickupType === 'branch' || ride.pickupType === 'meeting_point') &&
        ride.pickupLabel.trim()
      ) {
        location = ride.pickupLabel.trim();
      } else {
        location = 'Abholort (Datenschutzmodus)';
      }

      descriptionLines = [
        `Ausbildungsart: ${categoryLabel}`,
        `Klasse: ${LICENSE_CLASS_LABELS[ride.studentLicenseClass] ?? ride.studentLicenseClass}`,
        ...(cleanTopic ? [`Thema: ${cleanTopic}`] : []),
        `Fahrzeug: ${vehicleDisplay}`,
        `Dauer: ${ride.durationMin} Min.`,
        ...(isMultiInstructorOfficeFeed ? [`Fahrlehrer: ${ride.instructorName}`] : []),
        'Datenschutzmodus aktiv: Schülername & Privatadresse ausgeblendet.',
      ];
    } else {
      const officePrefix = isMultiInstructorOfficeFeed
        ? `[${formatShortPersonName(ride.instructorName)}] `
        : '';

      if (ride.category === 'practical_exam') {
        summary = `${officePrefix}Prüfung (TÜV/DEKRA): ${ride.studentName}`;
      } else if (ride.isWarmUp) {
        summary = `${officePrefix}Aufwärmfahrt: ${ride.studentName}${cleanTopic ? ` · ${cleanTopic}` : ''}`;
      } else {
        summary = `${officePrefix}${ride.studentName} (${shortCat}${cleanTopic ? ` · ${cleanTopic}` : ''})`;
      }

      const pickupDisplay = formatLocationDisplay(ride.pickupLabel, ride.pickupAddress);
      const dropoffDisplay = formatLocationDisplay(ride.dropoffLabel, ride.dropoffAddress);
      if (ride.category === 'practical_exam' && (ride.examLocationAddress || ride.examLocationLabel)) {
        location = formatLocationDisplay(
          ride.examLocationLabel || 'Prüfungszentrum',
          ride.examLocationAddress || '',
        );
      } else {
        location = pickupDisplay;
      }

      descriptionLines = [
        `Schüler: ${ride.studentName} (Klasse ${ride.studentLicenseClass})`,
        ...(isMultiInstructorOfficeFeed ? [`Fahrlehrer: ${ride.instructorName}`] : []),
        `Ausbildungsart: ${categoryLabel}`,
        ...(cleanTopic ? [`Thema: ${cleanTopic}`] : []),
        `Fahrzeug: ${vehicleDisplay}`,
        `Dauer: ${ride.durationMin} Min.`,
        `Abholort: ${pickupDisplay}`,
        ...(dropoffDisplay.toLowerCase() !== pickupDisplay.toLowerCase()
          ? [`Zielort: ${dropoffDisplay}`]
          : []),
        ...(ride.examLocationLabel?.trim()
          ? [
              `Prüfungsort: ${formatLocationDisplay(
                ride.examLocationLabel,
                ride.examLocationAddress ?? '',
              )}`,
            ]
          : []),
        ...(isCancelled && ride.cancellationReason?.trim()
          ? [`Stornogrund: ${ride.cancellationReason.trim()}`]
          : []),
      ];
    }

    if (isCancelled) {
      summary = `[ABGESAGT] ${summary}`;
    }

    lines.push(
      'BEGIN:VEVENT',
      `UID:ride-${ride.id}@${ICAL_UID_DOMAIN}`,
      `DTSTAMP:${dtStamp}`,
      `LAST-MODIFIED:${lastModified}`,
      `SEQUENCE:${sequence}`,
      `DTSTART;TZID=Europe/Berlin:${dtStart}`,
      `DTEND;TZID=Europe/Berlin:${dtEnd}`,
      `SUMMARY:${escapeIcsText(summary)}`,
      `LOCATION:${escapeIcsText(location)}`,
      `DESCRIPTION:${escapeIcsText(descriptionLines.join('\n'))}`,
      statusProp,
    );

    if (isStudent && !isCancelled) {
      lines.push(
        'BEGIN:VALARM',
        'ACTION:DISPLAY',
        'TRIGGER:-PT60M',
        'DESCRIPTION:Erinnerung: Fahrstunde in 60 Minuten',
        'END:VALARM',
      );
    }

    lines.push('END:VEVENT');
  }

  // Weekly time blocks (e.g. Theorieunterricht) are staff/instructor-only
  if (!isStudent) {
    const defaultSchoolLoc = formatLocationDisplay(
      params.schoolName,
      params.schoolAddress ?? '',
    );

    for (const block of params.timeBlocks) {
      const { startClean, endClean } = resolveEndTimeSafe(
        block.startTime,
        block.endTime,
        60,
      );
      const dtStart = toBerlinIcsLocalStamp(block.blockDate, startClean);
      const dtEnd = toBerlinIcsLocalStamp(block.blockDate, endClean);
      const lastModified = toUtcDtstamp(
        toValidDate(block.updatedAt ?? block.createdAt, now),
      );
      const sequence = Math.max(0, Number(block.icalSequence) || 0);
      const catLabel =
        SCHEDULE_TIME_BLOCK_CATEGORY_LABELS[block.blockCategory] ?? 'Zeitblock';
      const cleanTitle = block.title.trim() || catLabel;
      const titleAlreadyStartsWithCategory = cleanTitle
        .toLowerCase()
        .startsWith(catLabel.toLowerCase());
      const baseSummary = titleAlreadyStartsWithCategory
        ? cleanTitle
        : `[${catLabel}] ${cleanTitle}`;
      const summary =
        isMultiInstructorOfficeFeed && block.instructorName?.trim()
          ? `[${formatShortPersonName(block.instructorName)}] ${baseSummary}`
          : baseSummary;
      const location = block.branchName?.trim()
        ? formatLocationDisplay(block.branchName, block.branchAddress ?? '')
        : defaultSchoolLoc;

      const blockDescLines = [
        `Kategorie: ${catLabel}`,
        `Geltungsbereich: ${
          block.instructorName?.trim()
            ? `Fahrlehrer ${block.instructorName.trim()}`
            : 'Gesamte Fahrschule'
        }`,
        ...(block.bufferBeforeMin > 0 || block.bufferAfterMin > 0
          ? [
              `An-/Abfahrtspuffer: ${block.bufferBeforeMin} Min. vorher / ${block.bufferAfterMin} Min. nachher`,
            ]
          : []),
      ];

      lines.push(
        'BEGIN:VEVENT',
        `UID:block-${block.id}@${ICAL_UID_DOMAIN}`,
        `DTSTAMP:${dtStamp}`,
        `LAST-MODIFIED:${lastModified}`,
        `SEQUENCE:${sequence}`,
        `DTSTART;TZID=Europe/Berlin:${dtStart}`,
        `DTEND;TZID=Europe/Berlin:${dtEnd}`,
        `SUMMARY:${escapeIcsText(summary)}`,
        `LOCATION:${escapeIcsText(location)}`,
        `DESCRIPTION:${escapeIcsText(blockDescLines.join('\n'))}`,
        'STATUS:CONFIRMED',
        'END:VEVENT',
      );
    }
  }

  lines.push('END:VCALENDAR');
  return `${lines.map(foldIcsLine).join('\r\n')}\r\n`;
}

export async function loadCalendarFeedUserById(
  userId: string,
): Promise<CalendarFeedUserRow | null> {
  const res = await getPool().query<CalendarFeedUserRow>(
    `SELECT u.id, u.role, u.full_name, u.school_id,
            ds.name AS school_name, ds.address AS school_street,
            u.instructor_id, u.primary_instructor_id,
            u.is_active,
            COALESCE(u.email_verified, TRUE) AS email_verified,
            COALESCE(u.admin_approved, TRUE) AS admin_approved,
            u.student_status, u.training_status,
            u.practical_exam_status,
            COALESCE(u.practical_exam_visible_to_student, TRUE) AS practical_exam_visible_to_student,
            u.archived_at, u.updated_at,
            u.home_street, u.home_postal_code, u.home_city,
            COALESCE(u.ical_feed_enabled, FALSE) AS ical_feed_enabled,
            u.ical_feed_token,
            COALESCE(u.ical_privacy_mode, 'full') AS ical_privacy_mode,
            u.ical_feed_last_accessed_at,
            COALESCE(u.ical_feed_scope, 'own') AS ical_feed_scope,
            u.ical_feed_instructor_id,
            u.ical_feed_branch_id,
            COALESCE(prim.min_cancel_notice_hours, inst.min_cancel_notice_hours, 24) AS min_cancel_notice_hours
       FROM users u
       LEFT JOIN driving_schools ds ON ds.id = u.school_id
       LEFT JOIN users prim ON prim.id = u.primary_instructor_id
       LEFT JOIN users inst ON inst.id = u.instructor_id
      WHERE u.id = $1
      LIMIT 1`,
    [userId],
  );
  return res.rows[0] ?? null;
}

export async function loadCalendarFeedUserByToken(
  token: string,
): Promise<CalendarFeedUserRow | null> {
  const res = await getPool().query<CalendarFeedUserRow>(
    `SELECT u.id, u.role, u.full_name, u.school_id,
            ds.name AS school_name, ds.address AS school_street,
            u.instructor_id, u.primary_instructor_id,
            u.is_active,
            COALESCE(u.email_verified, TRUE) AS email_verified,
            COALESCE(u.admin_approved, TRUE) AS admin_approved,
            u.student_status, u.training_status,
            u.practical_exam_status,
            COALESCE(u.practical_exam_visible_to_student, TRUE) AS practical_exam_visible_to_student,
            u.archived_at, u.updated_at,
            u.home_street, u.home_postal_code, u.home_city,
            COALESCE(u.ical_feed_enabled, FALSE) AS ical_feed_enabled,
            u.ical_feed_token,
            COALESCE(u.ical_privacy_mode, 'full') AS ical_privacy_mode,
            u.ical_feed_last_accessed_at,
            COALESCE(u.ical_feed_scope, 'own') AS ical_feed_scope,
            u.ical_feed_instructor_id,
            u.ical_feed_branch_id,
            COALESCE(prim.min_cancel_notice_hours, inst.min_cancel_notice_hours, 24) AS min_cancel_notice_hours
       FROM users u
       LEFT JOIN driving_schools ds ON ds.id = u.school_id
       LEFT JOIN users prim ON prim.id = u.primary_instructor_id
       LEFT JOIN users inst ON inst.id = u.instructor_id
      WHERE u.ical_feed_token = $1
      LIMIT 1`,
    [token],
  );
  return res.rows[0] ?? null;
}

export async function buildCalendarFeedSettingsDto(
  user: CalendarFeedUserRow,
  apiBaseUrl: string,
): Promise<CalendarFeedSettingsDto> {
  const canConfigurePrivacyMode = isSchoolStaffRole(user.role);
  const canConfigureOfficeScope = isSchoolAdminRole(user.role) || isDispatcherRole(user.role);
  const effectiveScope = normalizeEffectiveScopeForUser(user.role, user.ical_feed_scope);
  const urls = user.ical_feed_enabled
    ? buildCalendarFeedUrls(user.ical_feed_token, apiBaseUrl)
    : { httpsUrl: null, webcalUrl: null };

  let availableInstructors: Array<{ id: string; fullName: string }> = [];
  let availableBranches: Array<{ id: string; name: string }> = [];

  if (canConfigureOfficeScope && user.school_id) {
    const [instRes, branchRes] = await Promise.all([
      getPool().query<{ id: string; full_name: string }>(
        `SELECT id, full_name
           FROM users
          WHERE school_id = $1
            AND role IN ('school_admin', 'instructor')
            AND is_active = TRUE
          ORDER BY CASE WHEN role = 'school_admin' THEN 0 ELSE 1 END, full_name ASC`,
        [user.school_id],
      ),
      getPool().query<{ id: string; name: string }>(
        `SELECT id, name
           FROM branches
          WHERE school_id = $1
            AND is_active = TRUE
          ORDER BY name ASC`,
        [user.school_id],
      ),
    ]);
    availableInstructors = instRes.rows.map((r) => ({ id: r.id, fullName: r.full_name }));
    availableBranches = branchRes.rows.map((r) => ({ id: r.id, name: r.name }));
  }

  return {
    enabled: Boolean(user.ical_feed_enabled && user.ical_feed_token),
    httpsUrl: urls.httpsUrl,
    webcalUrl: urls.webcalUrl,
    privacyMode: user.ical_privacy_mode === 'anonymized' ? 'anonymized' : 'full',
    scope: effectiveScope,
    filterInstructorId: user.ical_feed_instructor_id ?? null,
    filterBranchId: user.ical_feed_branch_id ?? null,
    lastAccessedAt: user.ical_feed_last_accessed_at
      ? toValidDate(user.ical_feed_last_accessed_at, new Date()).toISOString()
      : null,
    role: user.role,
    canConfigurePrivacyMode,
    canConfigureOfficeScope,
    availableInstructors,
    availableBranches,
    windowDaysPast: ICAL_WINDOW_DAYS_PAST,
    windowDaysFuture: ICAL_WINDOW_DAYS_FUTURE,
    cancelledGraceHours: ICAL_CANCELLED_GRACE_HOURS,
    archivedStudentWarning: isStudentAccountArchivedOrPassed(user),
  };
}

interface RawFeedRideRow {
  id: string;
  lesson_date: string;
  start_time: string;
  end_time: string;
  duration_min: number;
  category: RideCategory | null;
  lesson_topic: string | null;
  status: LessonStatus;
  cancellation_reason: string | null;
  cancelled_at: Date | string | null;
  created_at: Date | string | null;
  updated_at: Date | string | null;
  ical_sequence: number | null;
  instructor_id: string;
  instructor_name: string | null;
  student_id: string;
  student_name: string | null;
  student_license_class: LicenseClass | null;
  vehicle_code: string | null;
  vehicle_label: string | null;
  secondary_vehicle_code: string | null;
  secondary_vehicle_label: string | null;
  transmission: string;
  pickup_type: string | null;
  pickup_label: string | null;
  pickup_address: string | null;
  dropoff_type: string | null;
  dropoff_label: string | null;
  dropoff_address: string | null;
  is_warm_up: boolean | null;
  exam_session_id: string | null;
  exam_location_label: string | null;
  exam_location_address: string | null;
  min_cancel_notice_hours: number | null;
  practical_exam_visible_to_student: boolean | null;
  is_published?: boolean | null;
  buddy_handover_ride_id?: string | null;
}

function mapRawFeedRideRow(r: RawFeedRideRow): CalendarFeedRideRecord {
  return {
    id: r.id,
    lessonDate: String(r.lesson_date).slice(0, 10),
    startTime: normalizePgTime(r.start_time),
    endTime: normalizePgTime(r.end_time),
    durationMin: Number(r.duration_min) || 45,
    category: r.category ?? 'regular',
    lessonTopic: r.lesson_topic ?? null,
    status: r.status,
    cancellationReason: r.cancellation_reason ?? null,
    cancelledAt: r.cancelled_at ?? null,
    createdAt: r.created_at ?? null,
    updatedAt: r.updated_at ?? null,
    icalSequence: Number(r.ical_sequence ?? 0),
    instructorId: r.instructor_id,
    instructorName: r.instructor_name?.trim() || 'Fahrlehrer',
    studentId: r.student_id,
    studentName: r.student_name?.trim() || 'Fahrschüler',
    studentLicenseClass: r.student_license_class ?? 'B',
    vehicleCode: r.vehicle_code ?? null,
    vehicleLabel: r.vehicle_label ?? null,
    secondaryVehicleCode: r.secondary_vehicle_code ?? null,
    secondaryVehicleLabel: r.secondary_vehicle_label ?? null,
    transmission: r.transmission || 'manual',
    pickupType: r.pickup_type || 'home',
    pickupLabel: r.pickup_label ?? '',
    pickupAddress: r.pickup_address ?? '',
    dropoffType: r.dropoff_type || 'home',
    dropoffLabel: r.dropoff_label ?? '',
    dropoffAddress: r.dropoff_address ?? '',
    isWarmUp: Boolean(r.is_warm_up),
    examSessionId: r.exam_session_id ?? null,
    examLocationLabel: r.exam_location_label ?? null,
    examLocationAddress: r.exam_location_address ?? null,
    minCancelNoticeHours: r.min_cancel_notice_hours ?? null,
    practicalExamVisibleToStudent:
      r.practical_exam_visible_to_student !== undefined &&
      r.practical_exam_visible_to_student !== null
        ? Boolean(r.practical_exam_visible_to_student)
        : true,
  };
}

interface RawFeedBlockRow {
  id: string;
  title: string;
  block_category: ScheduleTimeBlockCategory;
  block_date: string;
  start_time: string;
  end_time: string;
  buffer_before_min: number | null;
  buffer_after_min: number | null;
  instructor_id: string | null;
  instructor_name: string | null;
  branch_id: string | null;
  branch_name: string | null;
  branch_street: string | null;
  branch_postal_code: string | null;
  branch_city: string | null;
  created_at: Date | string | null;
  updated_at: Date | string | null;
  ical_sequence: number | null;
}

async function loadStudentAllowlist(
  user: CalendarFeedUserRow,
): Promise<StudentLocationAllowlist> {
  const safeAddresses = new Set<string>();
  const safeLabels = new Set<string>();
  const safeHomeLabels = new Set<string>();

  const ownHomeAddress = buildSingleLineAddress(
    user.home_street,
    user.home_postal_code,
    user.home_city,
  );
  if (ownHomeAddress) {
    safeAddresses.add(normalizeLocationKey(ownHomeAddress));
  }
  const ownHomeLabel = `Wohnort ${user.full_name}`.trim();
  safeHomeLabels.add(normalizeLocationKey(ownHomeLabel));
  safeLabels.add(normalizeLocationKey(ownHomeLabel));
  safeLabels.add('wohnort');

  const pool = getPool();
  const [branchRes, specialRes, savedRes] = await Promise.all([
    user.school_id
      ? pool.query<{ name: string; street: string; postal_code: string; city: string }>(
          `SELECT name, street, postal_code, city
             FROM branches
            WHERE school_id = $1`,
          [user.school_id],
        )
      : Promise.resolve({ rows: [] as Array<{ name: string; street: string; postal_code: string; city: string }> }),
    user.school_id
      ? pool.query<{ label: string; street: string; postal_code: string; city: string }>(
          `SELECT label, street, postal_code, city
             FROM special_locations
            WHERE school_id = $1`,
          [user.school_id],
        )
      : Promise.resolve({ rows: [] as Array<{ label: string; street: string; postal_code: string; city: string }> }),
    pool.query<{ label: string; street: string; postal_code: string; city: string }>(
      `SELECT label, street, postal_code, city
         FROM student_saved_locations
        WHERE student_id = $1`,
      [user.id],
    ),
  ]);

  for (const b of branchRes.rows) {
    if (b.name?.trim()) safeLabels.add(normalizeLocationKey(b.name));
    const addr = buildSingleLineAddress(b.street, b.postal_code, b.city);
    if (addr) safeAddresses.add(normalizeLocationKey(addr));
  }
  for (const sp of specialRes.rows) {
    if (sp.label?.trim()) safeLabels.add(normalizeLocationKey(sp.label));
    const addr = buildSingleLineAddress(sp.street, sp.postal_code, sp.city);
    if (addr) safeAddresses.add(normalizeLocationKey(addr));
  }
  for (const loc of savedRes.rows) {
    if (loc.label?.trim()) safeLabels.add(normalizeLocationKey(loc.label));
    const addr = buildSingleLineAddress(loc.street, loc.postal_code, loc.city);
    if (addr) safeAddresses.add(normalizeLocationKey(addr));
  }

  return { safeAddresses, safeLabels, safeHomeLabels };
}

export async function generateLiveCalendarFeedForUser(params: {
  user: CalendarFeedUserRow;
  now?: Date;
}): Promise<{ icsContent: string; archivedStudentPastGrace: boolean }> {
  const { user } = params;
  const now = params.now ?? new Date();
  const todayIso = getBerlinTodayIso(now);
  const fromDate = addDays(todayIso, -ICAL_WINDOW_DAYS_PAST);

  const isArchivedStudent = isStudentAccountArchivedOrPassed(user);
  if (
    isArchivedStudent &&
    isArchivedStudentPastFeedGracePeriod(user, now, ICAL_ARCHIVED_STUDENT_GRACE_DAYS)
  ) {
    return { icsContent: '', archivedStudentPastGrace: true };
  }

  // Archived/passed students within grace period receive only past window events (no future rides)
  const toDate = isArchivedStudent
    ? addDays(todayIso, -1)
    : addDays(todayIso, ICAL_WINDOW_DAYS_FUTURE);

  const pool = getPool();
  const effectiveScope = normalizeEffectiveScopeForUser(user.role, user.ical_feed_scope);
  const effectiveSchoolId = user.school_id ?? user.id;

  let rides: CalendarFeedRideRecord[] = [];
  let timeBlocks: CalendarFeedBlockRecord[] = [];
  let studentAllowlist: StudentLocationAllowlist | undefined;
  let filterInstructorName: string | null = null;
  let filterBranchName: string | null = null;

  if (toDate >= fromDate) {
    if (isStudentRole(user.role)) {
      studentAllowlist = await loadStudentAllowlist(user);
      const rideRes = await pool.query<RawFeedRideRow>(
        `SELECT pr.id,
                TO_CHAR(pr.lesson_date, 'YYYY-MM-DD') AS lesson_date,
                pr.start_time, pr.end_time, pr.duration_min,
                pr.category, pr.lesson_topic, pr.status,
                pr.cancellation_reason, pr.cancelled_at,
                pr.created_at, pr.updated_at,
                COALESCE(pr.ical_sequence, 0) AS ical_sequence,
                pr.instructor_id,
                inst.full_name AS instructor_name,
                pr.student_id,
                stu.full_name AS student_name,
                stu.license_class AS student_license_class,
                v.code AS vehicle_code, v.label AS vehicle_label,
                sv.code AS secondary_vehicle_code, sv.label AS secondary_vehicle_label,
                pr.transmission,
                pr.pickup_type, pr.pickup_label, pr.pickup_address,
                pr.dropoff_type, pr.dropoff_label, pr.dropoff_address,
                COALESCE(pr.is_warm_up, FALSE) AS is_warm_up,
                pr.exam_session_id,
                es.exam_location_label, es.exam_location_address,
                COALESCE(prim.min_cancel_notice_hours, inst.min_cancel_notice_hours, 24) AS min_cancel_notice_hours,
                COALESCE(stu.practical_exam_visible_to_student, TRUE) AS practical_exam_visible_to_student,
                COALESCE(pr.is_published, TRUE) AS is_published,
                pr.buddy_handover_ride_id
           FROM planned_rides pr
           JOIN users stu ON stu.id = pr.student_id
           LEFT JOIN users inst ON inst.id = pr.instructor_id
           LEFT JOIN users prim ON prim.id = stu.primary_instructor_id
           LEFT JOIN vehicles v ON v.id = pr.vehicle_id
           LEFT JOIN vehicles sv ON sv.id = pr.secondary_vehicle_id
           LEFT JOIN exam_sessions es ON es.id = pr.exam_session_id
          WHERE pr.student_id = $1
            AND COALESCE(pr.is_published, TRUE) = TRUE
            AND pr.lesson_date BETWEEN $2::date AND $3::date
          ORDER BY pr.lesson_date ASC, pr.start_time ASC`,
        [user.id, fromDate, toDate],
      );
      const publishedRows = rideRes.rows.filter((r) => r.is_published !== false);
      rides = publishedRows.map(mapRawFeedRideRow);
      const handoverIds = Array.from(
        new Set(
          publishedRows
            .filter((r) => Boolean(r.buddy_handover_ride_id))
            .map((r) => String(r.buddy_handover_ride_id)),
        ),
      );
      if (handoverIds.length > 0) {
        try {
          const bRes = await pool.query<{ ride_id: string; full_name: string }>(
            `SELECT br.id AS ride_id, bs.full_name
               FROM planned_rides br
               JOIN users bs ON bs.id = br.student_id
              WHERE br.id = ANY($1::uuid[])`,
            [handoverIds],
          );
          const fnMap = new Map(
            bRes.rows.map((br) => [
              br.ride_id,
              String(br.full_name ?? '').trim().split(/\s+/)[0] || null,
            ]),
          );
          for (let i = 0; i < rides.length; i += 1) {
            const hId = publishedRows[i]?.buddy_handover_ride_id;
            if (hId && fnMap.get(hId)) {
              rides[i].buddyFirstName = fnMap.get(hId) ?? null;
            }
          }
        } catch {
          // ignore on legacy mocks without buddy handover table/fields
        }
      }
    } else {
      const rideConditions: string[] = [
        'pr.school_id = $1',
        'pr.lesson_date BETWEEN $2::date AND $3::date',
      ];
      const rideParams: unknown[] = [effectiveSchoolId, fromDate, toDate];

      const blockConditions: string[] = [
        'tb.school_id = $1',
        'tb.block_date BETWEEN $2::date AND $3::date',
      ];
      const blockParams: unknown[] = [effectiveSchoolId, fromDate, toDate];

      if (effectiveScope === 'own') {
        rideParams.push(user.id);
        rideConditions.push(`pr.instructor_id = $${rideParams.length}`);
        blockParams.push(user.id);
        blockConditions.push(
          `(tb.instructor_id = $${blockParams.length} OR tb.instructor_id IS NULL)`,
        );
      } else if (effectiveScope === 'instructor' && user.ical_feed_instructor_id) {
        rideParams.push(user.ical_feed_instructor_id);
        rideConditions.push(`pr.instructor_id = $${rideParams.length}`);
        blockParams.push(user.ical_feed_instructor_id);
        blockConditions.push(
          `(tb.instructor_id = $${blockParams.length} OR tb.instructor_id IS NULL)`,
        );
        const instMeta = await pool.query<{ full_name: string }>(
          'SELECT full_name FROM users WHERE id = $1 AND school_id = $2 LIMIT 1',
          [user.ical_feed_instructor_id, effectiveSchoolId],
        );
        filterInstructorName = instMeta.rows[0]?.full_name ?? null;
      } else if (effectiveScope === 'branch' && user.ical_feed_branch_id) {
        rideParams.push(user.ical_feed_branch_id);
        rideConditions.push(`pr.branch_id = $${rideParams.length}`);
        blockParams.push(user.ical_feed_branch_id);
        blockConditions.push(
          `(tb.branch_id = $${blockParams.length} OR (tb.instructor_id IS NULL AND tb.branch_id IS NULL))`,
        );
        const branchMeta = await pool.query<{ name: string }>(
          'SELECT name FROM branches WHERE id = $1 AND school_id = $2 LIMIT 1',
          [user.ical_feed_branch_id, effectiveSchoolId],
        );
        filterBranchName = branchMeta.rows[0]?.name ?? null;
      }

      const [rideRes, blockRes] = await Promise.all([
        pool.query<RawFeedRideRow>(
          `SELECT pr.id,
                  TO_CHAR(pr.lesson_date, 'YYYY-MM-DD') AS lesson_date,
                  pr.start_time, pr.end_time, pr.duration_min,
                  pr.category, pr.lesson_topic, pr.status,
                  pr.cancellation_reason, pr.cancelled_at,
                  pr.created_at, pr.updated_at,
                  COALESCE(pr.ical_sequence, 0) AS ical_sequence,
                  pr.instructor_id,
                  inst.full_name AS instructor_name,
                  pr.student_id,
                  stu.full_name AS student_name,
                  stu.license_class AS student_license_class,
                  v.code AS vehicle_code, v.label AS vehicle_label,
                  sv.code AS secondary_vehicle_code, sv.label AS secondary_vehicle_label,
                  pr.transmission,
                  pr.pickup_type, pr.pickup_label, pr.pickup_address,
                  pr.dropoff_type, pr.dropoff_label, pr.dropoff_address,
                  COALESCE(pr.is_warm_up, FALSE) AS is_warm_up,
                  pr.exam_session_id,
                  es.exam_location_label, es.exam_location_address,
                  24 AS min_cancel_notice_hours,
                  TRUE AS practical_exam_visible_to_student
             FROM planned_rides pr
             JOIN users stu ON stu.id = pr.student_id
             LEFT JOIN users inst ON inst.id = pr.instructor_id
             LEFT JOIN vehicles v ON v.id = pr.vehicle_id
             LEFT JOIN vehicles sv ON sv.id = pr.secondary_vehicle_id
             LEFT JOIN exam_sessions es ON es.id = pr.exam_session_id
            WHERE ${rideConditions.join(' AND ')}
            ORDER BY pr.lesson_date ASC, pr.start_time ASC`,
          rideParams,
        ),
        pool.query<RawFeedBlockRow>(
          `SELECT tb.id, tb.title, tb.block_category,
                  TO_CHAR(tb.block_date, 'YYYY-MM-DD') AS block_date,
                  tb.start_time, tb.end_time,
                  tb.buffer_before_min, tb.buffer_after_min,
                  tb.instructor_id,
                  inst.full_name AS instructor_name,
                  tb.branch_id,
                  b.name AS branch_name,
                  b.street AS branch_street,
                  b.postal_code AS branch_postal_code,
                  b.city AS branch_city,
                  tb.created_at,
                  COALESCE(tb.updated_at, tb.created_at) AS updated_at,
                  COALESCE(tb.ical_sequence, 0) AS ical_sequence
             FROM schedule_time_blocks tb
             LEFT JOIN users inst ON inst.id = tb.instructor_id
             LEFT JOIN branches b ON b.id = tb.branch_id
            WHERE ${blockConditions.join(' AND ')}
            ORDER BY tb.block_date ASC, tb.start_time ASC`,
          blockParams,
        ),
      ]);

      rides = rideRes.rows.map(mapRawFeedRideRow);
      timeBlocks = blockRes.rows.map((b) => ({
        id: b.id,
        title: b.title,
        blockCategory: b.block_category,
        blockDate: String(b.block_date).slice(0, 10),
        startTime: normalizePgTime(b.start_time),
        endTime: normalizePgTime(b.end_time),
        bufferBeforeMin: Number(b.buffer_before_min ?? 0),
        bufferAfterMin: Number(b.buffer_after_min ?? 0),
        instructorId: b.instructor_id ?? null,
        instructorName: b.instructor_name ?? null,
        branchId: b.branch_id ?? null,
        branchName: b.branch_name ?? null,
        branchAddress: buildSingleLineAddress(
          b.branch_street,
          b.branch_postal_code,
          b.branch_city,
        ),
        createdAt: b.created_at ?? null,
        updatedAt: b.updated_at ?? null,
        icalSequence: Number(b.ical_sequence ?? 0),
      }));
    }
  }

  const icsContent = buildLiveCalendarIcs({
    role: user.role,
    userFullName: user.full_name,
    schoolName: user.school_name?.trim() || 'Fahrschule',
    schoolAddress: user.school_street?.trim() || '',
    privacyMode: user.ical_privacy_mode === 'anonymized' ? 'anonymized' : 'full',
    scope: effectiveScope,
    filterInstructorName,
    filterBranchName,
    studentLocationAllowlist: studentAllowlist,
    defaultMinCancelNoticeHours: Number(user.min_cancel_notice_hours ?? 24),
    rides,
    timeBlocks,
    now,
  });

  return {
    icsContent,
    archivedStudentPastGrace: false,
  };
}
