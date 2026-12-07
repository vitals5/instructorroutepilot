import type {
  AiPlanningOptions,
  LessonStatus,
  LicenseClass,
  PlannableRideCategory,
  RideCategory,
  SpecialRideTargets,
  StudentDto,
  VehicleType,
} from '../types/api';

export const ALL_LICENSE_CLASSES: readonly LicenseClass[] = [
  'B',
  'B197',
  'B78',
  'BE',
  'A',
  'A2',
  'A1',
  'AM',
] as const;

export const ALL_VEHICLE_TYPES: readonly VehicleType[] = [
  'car_manual',
  'car_automatic',
  'motorcycle',
  'trailer',
  'support_vehicle',
] as const;

export const ALL_RIDE_CATEGORIES: readonly PlannableRideCategory[] = [
  'regular',
  'overland',
  'highway',
  'night',
  'special_class',
] as const;

export const ALL_CALENDAR_RIDE_CATEGORIES: readonly RideCategory[] = [
  ...ALL_RIDE_CATEGORIES,
  'practical_exam',
] as const;

export const RIDE_CATEGORY_LABELS: Record<RideCategory, string> = {
  regular: 'Allgemeine Fahrstunde',
  overland: 'Überlandfahrt',
  highway: 'Autobahnfahrt',
  night: 'Nacht-/Dunkelheitsfahrt',
  special_class: 'Klassen-Sonderfahrt (BE/Zweirad)',
  practical_exam: 'Praktische Prüfung',
};

export const RIDE_CATEGORY_SHORT_LABELS: Record<RideCategory, string> = {
  regular: 'Allgemein',
  overland: 'Überland',
  highway: 'Autobahn',
  night: 'Nachtfahrt',
  special_class: 'Klassen-SF',
  practical_exam: 'Prüfung',
};

export const VEHICLE_TYPE_LABELS: Record<VehicleType, string> = {
  car_manual: 'PKW Schaltgetriebe',
  car_automatic: 'PKW Automatik',
  motorcycle: 'Motorrad / Zweirad',
  trailer: 'Anhänger',
  support_vehicle: 'Begleit- / Transportfahrzeug',
};

export const LICENSE_CLASS_LABELS: Record<LicenseClass, string> = {
  B: 'Klasse B (Schalter)',
  B197: 'Klasse B197 (Kombi)',
  B78: 'Klasse B78 (Automatik)',
  BE: 'Klasse BE (Anhänger)',
  A: 'Klasse A (Motorrad)',
  A2: 'Klasse A2 (Motorrad)',
  A1: 'Klasse A1 (Leichtkraftrad)',
  AM: 'Klasse AM (Moped/Roller)',
};

export const MAX_BLOCK_UNIT_OPTIONS = [1, 2, 3, 4] as const;

export const DEFAULT_AI_PLANNING_OPTIONS: AiPlanningOptions = {
  enabledCategories: ['regular'],
  preferSpecialBlocks: true,
  maxBlockUnits: 2,
};

export function getRequiredSpecialUnits(licenseClass: LicenseClass): SpecialRideTargets {
  switch (licenseClass) {
    case 'BE':
      return { overland: 3, highway: 1, night: 1, specialClass: 0 };
    case 'AM':
      return { overland: 0, highway: 0, night: 0, specialClass: 0 };
    case 'B':
    case 'B197':
    case 'B78':
    case 'A':
    case 'A2':
    case 'A1':
    default:
      return { overland: 5, highway: 4, night: 3, specialClass: 0 };
  }
}

export function isRideActiveStatus(status: LessonStatus): boolean {
  return (
    status !== 'cancelled' &&
    status !== 'cancelled_by_student' &&
    status !== 'cancelled_by_school' &&
    status !== 'cancelled_billable' &&
    status !== 'cancelled_free' &&
    status !== 'no_show'
  );
}

export function isStudentTrainingActive(
  student: Pick<StudentDto, 'isActive' | 'studentStatus' | 'practicalExamStatus' | 'trainingStatus'>,
): boolean {
  if (!student.isActive || student.studentStatus !== 'active') return false;
  if (student.practicalExamStatus === 'passed') return false;
  return (student.trainingStatus ?? 'active') === 'active';
}

export function isStudentArchivedOrPassed(
  student: Pick<StudentDto, 'isActive' | 'studentStatus' | 'practicalExamStatus' | 'trainingStatus'>,
): boolean {
  if (student.trainingStatus === 'archived' || student.trainingStatus === 'passed') return true;
  if (student.practicalExamStatus === 'passed') return true;
  return !student.isActive || student.studentStatus === 'completed';
}

export interface B197PhaseInfo {
  switchAt: number;
  inManualPhase: boolean;
  remainingBeforeManual: number;
  label: string;
}

export function getB197PhaseInfo(
  completedRegularUnits: number,
  switchAtLesson: number | null | undefined,
  manualLessonCount: number | null | undefined,
): B197PhaseInfo {
  const switchAt = Math.max(1, switchAtLesson ?? 5);
  const nextUnit = completedRegularUnits + 1;
  const maxManualEnd =
    manualLessonCount !== null && manualLessonCount !== undefined
      ? switchAt + manualLessonCount - 1
      : null;

  if (nextUnit < switchAt) {
    const remaining = Math.max(0, switchAt - 1 - completedRegularUnits);
    return {
      switchAt,
      inManualPhase: false,
      remainingBeforeManual: remaining,
      label: `Automatikphase (${completedRegularUnits}/${switchAt - 1} vor Wechsel · Schaltphase ab ${switchAt}. Std.)`,
    };
  }

  if (maxManualEnd !== null && nextUnit > maxManualEnd) {
    return {
      switchAt,
      inManualPhase: false,
      remainingBeforeManual: 0,
      label: `Schaltphase abgeschlossen (${switchAt}–${maxManualEnd} erledigt · Automatik)`,
    };
  }

  return {
    switchAt,
    inManualPhase: true,
    remainingBeforeManual: 0,
    label: `Schaltphase aktiv (ab ${switchAt}. Std.)`,
  };
}
