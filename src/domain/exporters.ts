import { addDays, formatDateDe, formatIsoDate, formatWeekdayShortDe, getWeekdayNumber, parseIsoDate, todayIso } from './dateUtils';
import { isRideActiveStatus, RIDE_CATEGORY_LABELS } from './trainingRules';
import type {
  BranchDto,
  InstructorWorkspaceDto,
  LessonStatus,
  PlannedRideDto,
  StudentDto,
  StudentPortalLesson,
  StudentPortalProfile,
} from '../types/api';

export const STATUS_LABELS: Record<LessonStatus, string> = {
  draft: 'KI-Entwurf',
  confirmed: 'Bestätigt',
  locked: 'Fixiert',
  completed: 'Absolviert',
  cancelled: 'Abgesagt',
  cancelled_by_student: 'Vom Schüler abgesagt',
  cancelled_by_school: 'Fahrschul-Absage (Ausfall)',
  cancelled_billable: 'Kostenpflichtig abgesagt',
  cancelled_free: 'Kostenfrei storniert (Slot übernommen)',
  no_show: 'Nicht erschienen',
};

export type DateRangePreset =
  | 'today'
  | 'this_week'
  | 'next_week'
  | 'this_month'
  | 'custom';

export interface LessonExportFilter {
  startDate?: string;
  endDate?: string;
  vehicleId?: string;
  branchId?: string;
  includeCancelled?: boolean;
}

export function resolveDateRangePreset(
  preset: Exclude<DateRangePreset, 'custom'>,
  referenceIso = todayIso(),
): { startDate: string; endDate: string } {
  if (preset === 'today') {
    return { startDate: referenceIso, endDate: referenceIso };
  }
  if (preset === 'this_week') {
    const weekday = getWeekdayNumber(referenceIso);
    const startDate = addDays(referenceIso, -(weekday - 1));
    return { startDate, endDate: addDays(startDate, 6) };
  }
  if (preset === 'next_week') {
    const weekday = getWeekdayNumber(referenceIso);
    const thisWeekStart = addDays(referenceIso, -(weekday - 1));
    const startDate = addDays(thisWeekStart, 7);
    return { startDate, endDate: addDays(startDate, 6) };
  }
  // this_month
  const dt = parseIsoDate(referenceIso);
  const first = new Date(dt.getFullYear(), dt.getMonth(), 1, 12, 0, 0, 0);
  const last = new Date(dt.getFullYear(), dt.getMonth() + 1, 0, 12, 0, 0, 0);
  return {
    startDate: formatIsoDate(first),
    endDate: formatIsoDate(last),
  };
}

export function filterLessonsForExport<
  T extends {
    date: string;
    startTime: string;
    status: LessonStatus;
    vehicleId?: string | null;
    branchId?: string | null;
  },
>(lessons: T[], filter?: LessonExportFilter): T[] {
  const start = filter?.startDate?.trim() || '';
  const end = filter?.endDate?.trim() || '';
  const vehicleId = filter?.vehicleId?.trim() || '';
  const branchId = filter?.branchId?.trim() || '';
  const includeCancelled = filter?.includeCancelled ?? true;

  return [...lessons]
    .filter((l) => {
      if (start && l.date < start) return false;
      if (end && l.date > end) return false;
      if (vehicleId && l.vehicleId !== vehicleId) return false;
      if (branchId && l.branchId !== branchId) return false;
      if (!includeCancelled && !isRideActiveStatus(l.status)) return false;
      return true;
    })
    .sort((a, b) =>
      `${a.date}_${a.startTime}`.localeCompare(`${b.date}_${b.startTime}`),
    );
}

function escapeCsvCell(value: string | number | null | undefined): string {
  const str = String(value ?? '').replace(/\r?\n/g, ' ');
  if (str.includes(';') || str.includes('"') || str.includes(',')) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function formatUnits45(durationMin: number): string {
  const units = durationMin / 45;
  return Number.isInteger(units) ? String(units) : units.toFixed(2).replace('.', ',');
}

function formatTransmissionLabel(tx: PlannedRideDto['transmission']): string {
  switch (tx) {
    case 'automatic':
      return 'Automatik';
    case 'manual':
      return 'Schalter';
    case 'mixed':
      return 'Kombination';
    default:
      return 'Ohne';
  }
}

function escapeIcsText(value: string): string {
  return value
    .replace(/\\/g, '\\\\')
    .replace(/\r?\n/g, '\\n')
    .replace(/,/g, '\\,')
    .replace(/;/g, '\\;');
}

const BERLIN_VTIMEZONE_LINES = [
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

function toBerlinIcsLocalStamp(dateIso: string, hhmm: string): string {
  return `${dateIso.replace(/-/g, '')}T${hhmm.replace(':', '')}00`;
}

function toUtcDtstamp(): string {
  return new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');
}

export function exportWorkspaceJson(workspace: InstructorWorkspaceDto): string {
  return JSON.stringify(workspace, null, 2);
}

export function exportFilteredLessonsJson(
  workspace: InstructorWorkspaceDto,
  filter?: LessonExportFilter,
): string {
  const studentMap = new Map(workspace.students.map((s) => [s.id, s]));
  const branchMap = new Map(workspace.branches.map((b) => [b.id, b]));
  const lessons = filterLessonsForExport(workspace.lessons, filter);
  return JSON.stringify(
    {
      exportedAt: new Date().toISOString(),
      instructorName: workspace.instructorProfile.fullName,
      filter: filter ?? null,
      lessonsCount: lessons.length,
      lessons: lessons.map((l) => {
        const stu = studentMap.get(l.studentId);
        const br = l.branchId ? branchMap.get(l.branchId) : null;
        return {
          ...l,
          studentName: stu?.fullName ?? null,
          licenseClass: stu?.licenseClass ?? null,
          branchName: br?.name ?? null,
          statusLabel: STATUS_LABELS[l.status] ?? l.status,
          units45: Number((l.durationMin / 45).toFixed(2)),
        };
      }),
    },
    null,
    2,
  );
}

export function exportLessonsToCsv(
  lessons: PlannedRideDto[],
  students: StudentDto[],
  branches: BranchDto[] = [],
  filter?: LessonExportFilter,
): string {
  const studentMap = new Map(students.map((s) => [s.id, s]));
  const branchMap = new Map(branches.map((b) => [b.id, b]));
  const effectiveFilter: LessonExportFilter = filter
    ? { ...filter, includeCancelled: filter.includeCancelled ?? false }
    : { includeCancelled: true };
  const filtered = filterLessonsForExport(lessons, effectiveFilter);

  const header = [
    'Datum',
    'Wochentag',
    'Start',
    'Ende',
    'Dauer (Min.)',
    'Einheiten (à 45 Min.)',
    'Schüler',
    'Klasse',
    'Filiale',
    'Fahrzeug',
    'Getriebe',
    'Zweitfahrzeug',
    'Kategorie',
    'Thema',
    'Abholung',
    'Ziel',
    'Leerfahrt (Min.)',
    'Status',
    'Absagegrund / Interne Notiz',
  ].join(';');

  const rows = filtered.map((l) => {
    const stu = studentMap.get(l.studentId);
    const branch = l.branchId ? branchMap.get(l.branchId) : null;
    const noteOrReason = [
      l.cancellationReason?.trim(),
      l.internalNotes?.trim(),
      l.aiNote?.trim(),
    ]
      .filter((v): v is string => Boolean(v))
      .join(' · ');
    return [
      escapeCsvCell(formatDateDe(l.date)),
      escapeCsvCell(formatWeekdayShortDe(l.date)),
      escapeCsvCell(l.startTime),
      escapeCsvCell(l.endTime),
      escapeCsvCell(l.durationMin),
      escapeCsvCell(formatUnits45(l.durationMin)),
      escapeCsvCell(stu?.fullName ?? 'Unbekannt'),
      escapeCsvCell(stu?.licenseClass ?? ''),
      escapeCsvCell(branch?.name ?? ''),
      escapeCsvCell(l.vehicleCode),
      escapeCsvCell(formatTransmissionLabel(l.transmission)),
      escapeCsvCell(l.secondaryVehicleCode ?? ''),
      escapeCsvCell(RIDE_CATEGORY_LABELS[l.category] ?? l.category),
      escapeCsvCell(l.lessonTopic ?? ''),
      escapeCsvCell(`${l.pickupLabel} (${l.pickupAddress})`),
      escapeCsvCell(`${l.dropoffLabel} (${l.dropoffAddress})`),
      escapeCsvCell(l.estimatedDeadheadMin),
      escapeCsvCell(STATUS_LABELS[l.status] ?? l.status),
      escapeCsvCell(noteOrReason),
    ].join(';');
  });

  return `\uFEFF${[header, ...rows].join('\r\n')}`;
}

export function exportLessonsToIcs(
  lessons: PlannedRideDto[],
  students: StudentDto[],
  branches: BranchDto[] = [],
  filter?: LessonExportFilter,
): string {
  const studentMap = new Map(students.map((s) => [s.id, s]));
  const branchMap = new Map(branches.map((b) => [b.id, b]));
  const dtstamp = toUtcDtstamp();
  const filtered = filterLessonsForExport(lessons, {
    ...filter,
    includeCancelled: filter?.includeCancelled ?? false,
  });

  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Fahrschulen RoutePilot//Driving School Scheduler//DE',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    'X-WR-CALNAME:Fahrschulen RoutePilot Fahrstunden',
    'X-WR-TIMEZONE:Europe/Berlin',
    ...BERLIN_VTIMEZONE_LINES,
  ];

  for (const l of filtered) {
    const stu = studentMap.get(l.studentId);
    const br = l.branchId ? branchMap.get(l.branchId) : null;
    const dtStart = toBerlinIcsLocalStamp(l.date, l.startTime);
    const dtEnd = toBerlinIcsLocalStamp(l.date, l.endTime);
    const summary = `${stu?.fullName ?? 'Fahrschüler'} (${l.vehicleCode}${
      l.secondaryVehicleCode ? `+${l.secondaryVehicleCode}` : ''
    }) · ${RIDE_CATEGORY_LABELS[l.category] ?? l.category}${
      l.lessonTopic?.trim() ? ` · ${l.lessonTopic.trim()}` : ''
    }`;
    const isOneWay =
      (l.pickupAddress || '').trim().toLowerCase() !== (l.dropoffAddress || '').trim().toLowerCase() ||
      (l.pickupLabel || '').trim().toLowerCase() !== (l.dropoffLabel || '').trim().toLowerCase();
    const descParts = [
      `Klasse: ${stu?.licenseClass ?? 'B'}`,
      `Fahrzeug: ${l.vehicleCode}${l.secondaryVehicleCode ? ` + ${l.secondaryVehicleCode}` : ''} (${formatTransmissionLabel(l.transmission)})`,
      `Status: ${STATUS_LABELS[l.status] ?? l.status}`,
      `Dauer: ${l.durationMin} Min.`,
      ...(isOneWay ? [`Abholung: ${l.pickupLabel} | Ende: ${l.dropoffLabel}`] : []),
      `Abholung: ${l.pickupLabel} (${l.pickupAddress})`,
      `Ziel: ${l.dropoffLabel} (${l.dropoffAddress})`,
    ];
    if (l.lessonTopic?.trim()) descParts.splice(1, 0, `Thema: ${l.lessonTopic.trim()}`);
    if (br) descParts.push(`Filiale: ${br.name}`);
    if (l.cancellationReason) descParts.push(`Absagegrund: ${l.cancellationReason}`);
    if (l.internalNotes?.trim()) descParts.push(`Interne Notiz: ${l.internalNotes.trim()}`);
    if (l.aiNote) descParts.push(`Hinweis: ${l.aiNote}`);

    lines.push(
      'BEGIN:VEVENT',
      `UID:${l.id}@instructorroutepilot.local`,
      `DTSTAMP:${dtstamp}`,
      `DTSTART;TZID=Europe/Berlin:${dtStart}`,
      `DTEND;TZID=Europe/Berlin:${dtEnd}`,
      `SUMMARY:${escapeIcsText(summary)}`,
      `LOCATION:${escapeIcsText(l.pickupAddress || l.pickupLabel)}`,
      `DESCRIPTION:${escapeIcsText(descParts.join('\n'))}`,
      `STATUS:${!isRideActiveStatus(l.status) ? 'CANCELLED' : 'CONFIRMED'}`,
      'END:VEVENT',
    );
  }

  lines.push('END:VCALENDAR');
  return lines.join('\r\n');
}

export function exportStudentLessonsToCsv(
  lessons: StudentPortalLesson[],
  studentName: string,
  filter?: LessonExportFilter,
): string {
  const filtered = filterLessonsForExport(lessons, filter);
  const header = [
    'Datum',
    'Wochentag',
    'Start',
    'Ende',
    'Dauer (Min.)',
    'Einheiten (à 45 Min.)',
    'Fahrschüler',
    'Kategorie',
    'Thema',
    'Fahrzeug',
    'Abholung',
    'Ziel',
    'Status',
    'Absagegrund',
  ].join(';');

  const rows = filtered.map((l) =>
    [
      escapeCsvCell(formatDateDe(l.date)),
      escapeCsvCell(formatWeekdayShortDe(l.date)),
      escapeCsvCell(l.startTime),
      escapeCsvCell(l.endTime),
      escapeCsvCell(l.durationMin),
      escapeCsvCell(formatUnits45(l.durationMin)),
      escapeCsvCell(studentName),
      escapeCsvCell(RIDE_CATEGORY_LABELS[l.category] ?? l.category),
      escapeCsvCell(l.lessonTopic ?? ''),
      escapeCsvCell(
        l.secondaryVehicleCode
          ? `${l.vehicleCode} + ${l.secondaryVehicleCode}`
          : `${l.vehicleCode} (${l.vehicleLabel})`,
      ),
      escapeCsvCell(`${l.pickupLabel} (${l.pickupAddress})`),
      escapeCsvCell(`${l.dropoffLabel} (${l.dropoffAddress})`),
      escapeCsvCell(STATUS_LABELS[l.status] ?? l.status),
      escapeCsvCell(l.cancellationReason ?? ''),
    ].join(';'),
  );

  return `\uFEFF${[header, ...rows].join('\r\n')}`;
}

export function exportStudentLessonsToIcs(
  lessons: StudentPortalLesson[],
  studentName: string,
  filter?: LessonExportFilter,
): string {
  const filtered = filterLessonsForExport(lessons, {
    ...filter,
    includeCancelled: filter?.includeCancelled ?? false,
  });
  const dtstamp = toUtcDtstamp();

  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Fahrschulen RoutePilot//Student Portal//DE',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    `X-WR-CALNAME:Meine Fahrstunden (${escapeIcsText(studentName)})`,
    'X-WR-TIMEZONE:Europe/Berlin',
    ...BERLIN_VTIMEZONE_LINES,
  ];

  for (const l of filtered) {
    const dtStart = toBerlinIcsLocalStamp(l.date, l.startTime);
    const dtEnd = toBerlinIcsLocalStamp(l.date, l.endTime);
    const summary = `Fahrstunde (${RIDE_CATEGORY_LABELS[l.category] ?? l.category}${
      l.lessonTopic?.trim() ? ` · ${l.lessonTopic.trim()}` : ''
    }) · ${l.vehicleCode}`;
    const isOneWay =
      (l.pickupAddress || '').trim().toLowerCase() !== (l.dropoffAddress || '').trim().toLowerCase() ||
      (l.pickupLabel || '').trim().toLowerCase() !== (l.dropoffLabel || '').trim().toLowerCase();
    const descParts = [
      `Fahrzeug: ${l.vehicleCode}${l.secondaryVehicleCode ? ` + ${l.secondaryVehicleCode}` : ''} (${formatTransmissionLabel(l.transmission)})`,
      `Status: ${STATUS_LABELS[l.status] ?? l.status}`,
      `Dauer: ${l.durationMin} Min.`,
      ...(isOneWay ? [`Abholung: ${l.pickupLabel} | Ende: ${l.dropoffLabel}`] : []),
      `Abholung: ${l.pickupLabel} (${l.pickupAddress})`,
      `Ziel: ${l.dropoffLabel} (${l.dropoffAddress})`,
    ];
    if (l.lessonTopic?.trim()) descParts.unshift(`Thema: ${l.lessonTopic.trim()}`);
    if (l.cancellationReason) descParts.push(`Absagegrund: ${l.cancellationReason}`);

    lines.push(
      'BEGIN:VEVENT',
      `UID:${l.id}@instructorroutepilot.local`,
      `DTSTAMP:${dtstamp}`,
      `DTSTART;TZID=Europe/Berlin:${dtStart}`,
      `DTEND;TZID=Europe/Berlin:${dtEnd}`,
      `SUMMARY:${escapeIcsText(summary)}`,
      `LOCATION:${escapeIcsText(l.pickupAddress || l.pickupLabel)}`,
      `DESCRIPTION:${escapeIcsText(descParts.join('\n'))}`,
      `STATUS:${!isRideActiveStatus(l.status) ? 'CANCELLED' : 'CONFIRMED'}`,
      'END:VEVENT',
    );
  }

  lines.push('END:VCALENDAR');
  return lines.join('\r\n');
}

export function exportStudentLessonsJson(
  profile: StudentPortalProfile | null,
  lessons: StudentPortalLesson[],
  filter?: LessonExportFilter,
): string {
  const filtered = filterLessonsForExport(lessons, filter);
  return JSON.stringify(
    {
      exportedAt: new Date().toISOString(),
      studentName: profile?.fullName ?? null,
      instructorName: profile?.instructorName ?? null,
      licenseClass: profile?.licenseClass ?? null,
      filter: filter ?? null,
      lessonsCount: filtered.length,
      lessons: filtered.map((l) => ({
        ...l,
        statusLabel: STATUS_LABELS[l.status] ?? l.status,
        units45: Number((l.durationMin / 45).toFixed(2)),
      })),
    },
    null,
    2,
  );
}
