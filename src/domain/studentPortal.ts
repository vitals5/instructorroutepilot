import type { RideCategory, StudentDto } from '../types/api';
import { formatDateDe, formatWeekdayShortDe, isValidIsoDate } from './dateUtils';

export type StudentPortalState = 'active' | 'invited' | 'no_portal' | 'disabled';

/**
 * Derives a clear 4-state portal status from the raw DB fields while keeping
 * the persisted `account_status` column (`pending_activation` | `active` | `disabled`) untouched.
 */
export function getStudentPortalState(
  student: Pick<
    StudentDto,
    | 'isActive'
    | 'accountStatus'
    | 'hasLogin'
    | 'email'
    | 'activeInviteToken'
    | 'inviteDeliveryStatus'
  >,
): StudentPortalState {
  if (!student.isActive || student.accountStatus === 'disabled') {
    return 'disabled';
  }
  if (
    student.hasLogin ||
    (student.accountStatus === 'active' && Boolean(student.email?.trim()))
  ) {
    return 'active';
  }
  if (
    Boolean(student.email?.trim()) ||
    Boolean(student.activeInviteToken) ||
    student.inviteDeliveryStatus === 'sent' ||
    student.inviteDeliveryStatus === 'failed'
  ) {
    return 'invited';
  }
  return 'no_portal';
}

function normalizeStudentName(name: string): string {
  return name.trim().replace(/\s+/g, ' ').toLowerCase();
}

/**
 * Returns active students whose normalized full name matches `fullName` (for soft duplicate warnings).
 */
export function findDuplicateStudentNameMatches(
  students: StudentDto[],
  fullName: string,
  excludeStudentId?: string | null,
): StudentDto[] {
  const normalized = normalizeStudentName(fullName);
  if (normalized.length < 2) return [];
  return students.filter(
    (s) =>
      s.isActive &&
      s.id !== excludeStudentId &&
      normalizeStudentName(s.fullName) === normalized,
  );
}

const SHARE_CATEGORY_LABELS: Record<RideCategory, string> = {
  regular: 'Übungsfahrt',
  overland: 'Überlandfahrt',
  highway: 'Autobahnfahrt',
  night: 'Nachtfahrt',
  special_class: 'Sonderfahrt',
  practical_exam: 'Praktische Prüfung',
};

export interface LessonShareTextInput {
  studentName?: string | null;
  date: string;
  startTime: string;
  endTime: string;
  category?: RideCategory | null;
  lessonTopic?: string | null;
  pickupLabel?: string | null;
  pickupAddress?: string | null;
  dropoffLabel?: string | null;
  vehicleCode?: string | null;
}

/**
 * Formats a concise German WhatsApp/SMS appointment summary for students (especially useful without email/portal).
 */
export function formatLessonShareText(input: LessonShareTextInput): string {
  const cleanName = input.studentName?.trim() || '';
  const firstName = cleanName ? cleanName.split(/\s+/)[0] : '';
  const greeting = firstName
    ? `Hallo ${firstName}, deine Fahrstunde steht fest:`
    : 'Deine Fahrstunde steht fest:';

  const dateLabel = isValidIsoDate(input.date)
    ? `${formatWeekdayShortDe(input.date)}., ${formatDateDe(input.date)}`
    : input.date;
  const timeRange = `${input.startTime.slice(0, 5)}–${input.endTime.slice(0, 5)} Uhr`;
  const categoryLabel =
    SHARE_CATEGORY_LABELS[input.category ?? 'regular'] ?? SHARE_CATEGORY_LABELS.regular;

  const lines = [greeting, `Termin: ${dateLabel}, ${timeRange} (${categoryLabel})`];

  const lessonTopic = input.lessonTopic?.trim() || '';
  if (lessonTopic) {
    lines.push(`Thema: ${lessonTopic}`);
  }

  const pickupLabel = input.pickupLabel?.trim() || '';
  const pickupAddress = input.pickupAddress?.trim() || '';
  if (pickupLabel || pickupAddress) {
    const pickupValue =
      pickupLabel && pickupAddress && !pickupLabel.toLowerCase().includes(pickupAddress.toLowerCase())
        ? `${pickupLabel} (${pickupAddress})`
        : pickupLabel || pickupAddress;
    lines.push(`Treffpunkt: ${pickupValue}`);
  }

  const dropoffLabel = input.dropoffLabel?.trim() || '';
  if (dropoffLabel && dropoffLabel.toLowerCase() !== pickupLabel.toLowerCase()) {
    lines.push(`Ziel: ${dropoffLabel}`);
  }

  const vehicleCode = input.vehicleCode?.trim() || '';
  if (vehicleCode) {
    lines.push(`Fahrzeug: ${vehicleCode}`);
  }

  return lines.join('\n');
}
