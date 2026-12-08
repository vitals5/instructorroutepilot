import { isValidIsoDate, todayIso } from './dateUtils';

/**
 * Resolves the initial start date for the slot finder, clamping past dates
 * to `today` so searches do not accidentally start in an earlier calendar week.
 */
export function resolveInitialSlotFinderDate(initialDate?: string, today?: string): string {
  const effectiveToday = today && isValidIsoDate(today) ? today : todayIso();
  if (initialDate && isValidIsoDate(initialDate) && initialDate >= effectiveToday) {
    return initialDate;
  }
  return effectiveToday;
}

/**
 * Keeps the selected student ID synchronized when a text filter narrows
 * the student dropdown, falling back to the first matching student or empty string.
 */
export function resolveSyncedStudentId(
  filteredStudents: ReadonlyArray<{ id: string }>,
  currentStudentId: string,
): string {
  if (currentStudentId && filteredStudents.some((s) => s.id === currentStudentId)) {
    return currentStudentId;
  }
  return filteredStudents[0]?.id ?? '';
}

/**
 * Determines whether the slot finder should automatically search outside saved
 * student availability windows because the student has none configured yet.
 */
export function shouldAutoIncludeWithoutAvailability(
  student: { availabilities?: ReadonlyArray<unknown> } | null | undefined,
): boolean {
  if (!student) return false;
  return (student.availabilities ?? []).length === 0;
}

/**
 * Validates slot finder search inputs and returns a user-facing German error
 * message when required fields or ranges are invalid, or `null` if valid.
 */
export function validateSlotFinderInput(params: {
  studentId: string;
  dateFrom: string;
  dateTo: string;
  weekdays: number[];
}): string | null {
  if (!params.studentId.trim()) {
    return 'Bitte zuerst einen Fahrschüler auswählen.';
  }
  if (!isValidIsoDate(params.dateFrom) || !isValidIsoDate(params.dateTo)) {
    return 'Bitte ein gültiges Start- und Enddatum angeben.';
  }
  if (params.dateTo < params.dateFrom) {
    return 'Das Enddatum muss am oder nach dem Startdatum liegen.';
  }
  if (!params.weekdays || params.weekdays.length === 0) {
    return 'Bitte mindestens einen Wochentag auswählen.';
  }
  return null;
}
