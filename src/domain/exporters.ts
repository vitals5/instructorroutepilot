import type {
  BranchDto,
  InstructorWorkspaceDto,
  PlannedRideDto,
  RideTransmissionType,
  StudentDto,
} from '../types/api';
import { formatDateDe, formatWeekdayShortDe } from './dateUtils';
import { isRideActiveStatus, RIDE_CATEGORY_LABELS } from './trainingRules';

function escapeCsvCell(value: string | number | boolean | undefined | null): string {
  const str = String(value ?? '');
  if (str.includes(';') || str.includes('"') || str.includes('\n') || str.includes('\r')) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function formatTxLabel(tx: RideTransmissionType): string {
  if (tx === 'automatic') return 'Automatik';
  if (tx === 'mixed') return 'Gespann';
  if (tx === 'none') return 'Ohne Getriebe';
  return 'Schalter';
}

const STATUS_LABELS: Record<PlannedRideDto['status'], string> = {
  draft: 'KI-Entwurf',
  confirmed: 'Bestätigt',
  locked: 'Fixiert',
  completed: 'Absolviert',
  cancelled: 'Abgesagt',
  no_show: 'Nicht erschienen',
};

export function exportWorkspaceJson(workspace: InstructorWorkspaceDto): string {
  return JSON.stringify(
    {
      appName: 'InstructorRoutePilot',
      exportedAt: new Date().toISOString(),
      data: workspace,
    },
    null,
    2,
  );
}

export function exportLessonsToCsv(
  lessons: PlannedRideDto[],
  students: StudentDto[],
  branches: BranchDto[],
): string {
  const header = [
    'Datum',
    'Wochentag',
    'Start',
    'Ende',
    'Fahrschüler',
    'Klasse',
    'Fahrzeug',
    'Getriebe',
    'Zweitfahrzeug',
    'Kategorie',
    'Filiale',
    'Abholort',
    'Abholadresse',
    'Zielort',
    'Zieladresse',
    'Status',
    'Leerfahrt (Min)',
    'Notiz',
  ];

  const sorted = lessons
    .slice()
    .sort((a, b) =>
      a.date === b.date ? a.startTime.localeCompare(b.startTime) : a.date.localeCompare(b.date),
    );

  const rows = sorted.map((lesson) => {
    const student = students.find((s) => s.id === lesson.studentId);
    const branch = lesson.branchId ? branches.find((b) => b.id === lesson.branchId) : undefined;
    return [
      formatDateDe(lesson.date),
      formatWeekdayShortDe(lesson.date),
      lesson.startTime,
      lesson.endTime,
      student?.fullName ?? lesson.studentId,
      student?.licenseClass ?? '',
      lesson.vehicleCode,
      formatTxLabel(lesson.transmission),
      lesson.secondaryVehicleCode ?? '',
      RIDE_CATEGORY_LABELS[lesson.category ?? 'regular'],
      branch?.name ?? '',
      lesson.pickupLabel,
      lesson.pickupAddress,
      lesson.dropoffLabel,
      lesson.dropoffAddress,
      STATUS_LABELS[lesson.status],
      lesson.estimatedDeadheadMin,
      lesson.aiNote ?? '',
    ]
      .map(escapeCsvCell)
      .join(';');
  });

  return `\uFEFF${[header.map(escapeCsvCell).join(';'), ...rows].join('\r\n')}`;
}

function toIcsTimestamp(dateIso: string, hhmm: string): string {
  const d = dateIso.replace(/-/g, '');
  const t = hhmm.replace(':', '');
  return `${d}T${t}00`;
}

function escapeIcsText(text: string): string {
  return text
    .replace(/\\/g, '\\\\')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,')
    .replace(/\r?\n/g, '\\n');
}

export function exportLessonsToIcs(
  lessons: PlannedRideDto[],
  students: StudentDto[],
): string {
  const active = lessons.filter((l) => isRideActiveStatus(l.status));
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//InstructorRoutePilot//Fahrtenplanung//DE',
    'CALSCALE:GREGORIAN',
  ];

  for (const lesson of active) {
    const student = students.find((s) => s.id === lesson.studentId);
    const txLabel = formatTxLabel(lesson.transmission);
    const vehText = lesson.secondaryVehicleCode
      ? `${lesson.vehicleCode} + ${lesson.secondaryVehicleCode}`
      : lesson.vehicleCode;
    const catLabel = RIDE_CATEGORY_LABELS[lesson.category ?? 'regular'];
    const summary = `Fahrstunde: ${student?.fullName ?? 'Fahrschüler'} (${vehText} · ${txLabel})`;
    const desc = [
      `Kategorie: ${catLabel}`,
      `Fahrzeug: ${vehText} (${txLabel})`,
      `Abholung: ${lesson.pickupLabel} (${lesson.pickupAddress})`,
      `Ziel: ${lesson.dropoffLabel} (${lesson.dropoffAddress})`,
      lesson.aiNote ? `Notiz: ${lesson.aiNote}` : '',
    ]
      .filter(Boolean)
      .join('\n');

    lines.push(
      'BEGIN:VEVENT',
      `UID:${lesson.id}@instructorroutepilot.local`,
      `DTSTART:${toIcsTimestamp(lesson.date, lesson.startTime)}`,
      `DTEND:${toIcsTimestamp(lesson.date, lesson.endTime)}`,
      `SUMMARY:${escapeIcsText(summary)}`,
      `LOCATION:${escapeIcsText(lesson.pickupAddress || lesson.pickupLabel)}`,
      `DESCRIPTION:${escapeIcsText(desc)}`,
      'END:VEVENT',
    );
  }

  lines.push('END:VCALENDAR');
  return lines.join('\r\n');
}
