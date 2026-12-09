import type {
  AiPlanningOptions,
  BundledSpecialRideCategory,
  DrivingSchoolDto,
  PlannedRideDto,
  RideCategory,
  SpecialRideChainConfig,
  SpecialRideChainMode,
  StudentDto,
} from '../types/api';
import { getRequiredSpecialUnits, isRideActiveStatus } from './trainingRules';

export const DEFAULT_SPECIAL_RIDE_CHAIN_CONFIG: SpecialRideChainConfig = {
  overlandPreferredUnits: 2,
  highwayPreferredUnits: 2,
  nightPreferredUnits: 2,
  specialRideChainMode: 'prefer_bundled',
};

export const SPECIAL_RIDE_UNIT_RANGES = {
  overland: [1, 2, 3, 4, 5] as const,
  highway: [1, 2, 3, 4] as const,
  night: [1, 2, 3, 4] as const,
};

export const SPECIAL_RIDE_CATEGORY_LABELS: Record<BundledSpecialRideCategory, string> = {
  overland: 'Überland',
  highway: 'Autobahn',
  night: 'Nacht',
};

export function clampPreferredSpecialUnits(value: unknown, fallback = 2): number {
  const num = Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(1, Math.min(6, Math.round(num)));
}

export function normalizeSpecialRideChainMode(
  value: unknown,
  fallback: SpecialRideChainMode = 'prefer_bundled',
): SpecialRideChainMode {
  return value === 'strict_bundled' || value === 'prefer_bundled' ? value : fallback;
}

export function isBundledSpecialRideCategory(
  cat: RideCategory | null | undefined,
): cat is BundledSpecialRideCategory {
  return cat === 'overland' || cat === 'highway' || cat === 'night';
}

export function resolveSpecialRideChainConfig(
  school?: Partial<
    Pick<
      DrivingSchoolDto,
      | 'overlandPreferredUnits'
      | 'highwayPreferredUnits'
      | 'nightPreferredUnits'
      | 'specialRideChainMode'
    >
  > | null,
  planningOptions?: Partial<
    Pick<AiPlanningOptions, 'specialRideChainMode' | 'specialRidePreferredUnits'>
  > | null,
): SpecialRideChainConfig {
  const baseOverland = clampPreferredSpecialUnits(
    school?.overlandPreferredUnits,
    DEFAULT_SPECIAL_RIDE_CHAIN_CONFIG.overlandPreferredUnits,
  );
  const baseHighway = clampPreferredSpecialUnits(
    school?.highwayPreferredUnits,
    DEFAULT_SPECIAL_RIDE_CHAIN_CONFIG.highwayPreferredUnits,
  );
  const baseNight = clampPreferredSpecialUnits(
    school?.nightPreferredUnits,
    DEFAULT_SPECIAL_RIDE_CHAIN_CONFIG.nightPreferredUnits,
  );
  const baseMode = normalizeSpecialRideChainMode(
    school?.specialRideChainMode,
    DEFAULT_SPECIAL_RIDE_CHAIN_CONFIG.specialRideChainMode,
  );

  return {
    overlandPreferredUnits:
      planningOptions?.specialRidePreferredUnits?.overland !== undefined
        ? clampPreferredSpecialUnits(planningOptions.specialRidePreferredUnits.overland, baseOverland)
        : baseOverland,
    highwayPreferredUnits:
      planningOptions?.specialRidePreferredUnits?.highway !== undefined
        ? clampPreferredSpecialUnits(planningOptions.specialRidePreferredUnits.highway, baseHighway)
        : baseHighway,
    nightPreferredUnits:
      planningOptions?.specialRidePreferredUnits?.night !== undefined
        ? clampPreferredSpecialUnits(planningOptions.specialRidePreferredUnits.night, baseNight)
        : baseNight,
    specialRideChainMode:
      planningOptions?.specialRideChainMode !== undefined
        ? normalizeSpecialRideChainMode(planningOptions.specialRideChainMode, baseMode)
        : baseMode,
  };
}

export function getPreferredUnitsForSpecialCategory(
  category: RideCategory | null | undefined,
  config: SpecialRideChainConfig,
): number | null {
  switch (category) {
    case 'overland':
      return clampPreferredSpecialUnits(config.overlandPreferredUnits, 2);
    case 'highway':
      return clampPreferredSpecialUnits(config.highwayPreferredUnits, 2);
    case 'night':
      return clampPreferredSpecialUnits(config.nightPreferredUnits, 2);
    default:
      return null;
  }
}

export function buildSpecialRidePackagePlan(
  remainingUnits: number,
  preferredUnits: number,
): number[] {
  let rem = Math.max(0, Math.round(remainingUnits));
  const block = clampPreferredSpecialUnits(preferredUnits, 2);
  const parts: number[] = [];
  while (rem > 0) {
    const chunk = Math.min(block, rem);
    parts.push(chunk);
    rem -= chunk;
  }
  return parts;
}

export interface CategoryRemainingSummary {
  required: number;
  completed: number;
  scheduled: number;
  remaining: number;
}

export interface StudentRemainingSpecialUnitsResult {
  overland: CategoryRemainingSummary;
  highway: CategoryRemainingSummary;
  night: CategoryRemainingSummary;
  specialClass: CategoryRemainingSummary;
}

function resolveRideUnits(
  ride: Pick<PlannedRideDto, 'durationMin' | 'unitsCount'>,
  student: Pick<StudentDto, 'lessonDurationMin'>,
  defaultUnitMin: number,
): number {
  if (
    typeof ride.unitsCount === 'number' &&
    Number.isFinite(ride.unitsCount) &&
    ride.unitsCount > 0
  ) {
    return Math.round(ride.unitsCount);
  }
  const baseUnit = student.lessonDurationMin || defaultUnitMin || 45;
  return Math.max(1, Math.round(ride.durationMin / baseUnit));
}

export function computeRemainingSpecialRideUnits(params: {
  student: Pick<
    StudentDto,
    | 'id'
    | 'licenseClass'
    | 'lessonDurationMin'
    | 'requiredSpecialUnits'
    | 'completedOverlandUnits'
    | 'completedHighwayUnits'
    | 'completedNightUnits'
    | 'completedSpecialUnits'
  >;
  activeLessons?: ReadonlyArray<
    Pick<PlannedRideDto, 'id' | 'studentId' | 'status' | 'category' | 'durationMin' | 'unitsCount'>
  >;
  excludeLessonId?: string | null;
  defaultLessonDurationMin?: number;
}): StudentRemainingSpecialUnitsResult {
  const { student, activeLessons = [], excludeLessonId, defaultLessonDurationMin = 45 } = params;
  const req = student.requiredSpecialUnits ?? getRequiredSpecialUnits(student.licenseClass);

  const countScheduled = (cat: 'overland' | 'highway' | 'night' | 'special_class'): number => {
    let sum = 0;
    for (const r of activeLessons) {
      if (excludeLessonId && r.id === excludeLessonId) continue;
      if (r.studentId !== student.id) continue;
      if (!isRideActiveStatus(r.status) || r.status === 'completed') continue;
      if (r.category !== cat) continue;
      sum += resolveRideUnits(r, student, defaultLessonDurationMin);
    }
    return sum;
  };

  const buildEntry = (
    required: number,
    completed: number,
    cat: 'overland' | 'highway' | 'night' | 'special_class',
  ): CategoryRemainingSummary => {
    const cleanReq = Math.max(0, Math.round(required));
    const cleanDone = Math.max(0, Math.round(completed));
    const scheduled = countScheduled(cat);
    const remaining = Math.max(0, cleanReq - cleanDone - scheduled);
    return { required: cleanReq, completed: cleanDone, scheduled, remaining };
  };

  return {
    overland: buildEntry(req.overland, student.completedOverlandUnits ?? 0, 'overland'),
    highway: buildEntry(req.highway, student.completedHighwayUnits ?? 0, 'highway'),
    night: buildEntry(req.night, student.completedNightUnits ?? 0, 'night'),
    specialClass: buildEntry(req.specialClass, student.completedSpecialUnits ?? 0, 'special_class'),
  };
}

export interface SpecialBlockRecommendation {
  isBundledSpecial: boolean;
  category: RideCategory;
  requiredUnits: number;
  completedUnits: number;
  scheduledUnits: number;
  remainingUnits: number;
  preferredUnits: number;
  recommendedUnits: number;
  recommendedDurationMin: number;
  wasCappedToRemaining: boolean;
  allRequiredAlreadyDone: boolean;
  packageBreakdown: number[];
}

export function computeRecommendedSpecialBlock(params: {
  category: RideCategory;
  student: Pick<
    StudentDto,
    | 'id'
    | 'licenseClass'
    | 'lessonDurationMin'
    | 'requiredSpecialUnits'
    | 'completedOverlandUnits'
    | 'completedHighwayUnits'
    | 'completedNightUnits'
    | 'completedSpecialUnits'
  >;
  schoolConfig?: SpecialRideChainConfig | null;
  activeLessons?: ReadonlyArray<
    Pick<PlannedRideDto, 'id' | 'studentId' | 'status' | 'category' | 'durationMin' | 'unitsCount'>
  >;
  excludeLessonId?: string | null;
  defaultLessonDurationMin?: number;
}): SpecialBlockRecommendation {
  const { category, student, activeLessons, excludeLessonId, defaultLessonDurationMin } = params;
  const cfg = params.schoolConfig ?? DEFAULT_SPECIAL_RIDE_CHAIN_CONFIG;

  if (!isBundledSpecialRideCategory(category)) {
    return {
      isBundledSpecial: false,
      category,
      requiredUnits: 0,
      completedUnits: 0,
      scheduledUnits: 0,
      remainingUnits: 0,
      preferredUnits: 1,
      recommendedUnits: 1,
      recommendedDurationMin: student.lessonDurationMin || 45,
      wasCappedToRemaining: false,
      allRequiredAlreadyDone: false,
      packageBreakdown: [],
    };
  }

  const all = computeRemainingSpecialRideUnits({
    student,
    activeLessons,
    excludeLessonId,
    defaultLessonDurationMin,
  });
  const entry = all[category];
  const preferredUnits = getPreferredUnitsForSpecialCategory(category, cfg) ?? 2;
  const recommendedUnits =
    entry.remaining > 0 ? Math.min(preferredUnits, entry.remaining) : 1;

  return {
    isBundledSpecial: true,
    category,
    requiredUnits: entry.required,
    completedUnits: entry.completed,
    scheduledUnits: entry.scheduled,
    remainingUnits: entry.remaining,
    preferredUnits,
    recommendedUnits,
    recommendedDurationMin: recommendedUnits * 45,
    wasCappedToRemaining: entry.remaining > 0 && entry.remaining < preferredUnits,
    allRequiredAlreadyDone: entry.required > 0 && entry.remaining === 0,
    packageBreakdown: buildSpecialRidePackagePlan(entry.remaining, preferredUnits),
  };
}

export function evaluateSpecialBlockExcessWarning(params: {
  category: RideCategory;
  proposedUnits: number;
  recommendation: SpecialBlockRecommendation;
}): { exceeded: boolean; excessUnits: number; message: string } | null {
  const { category, proposedUnits, recommendation } = params;
  if (!recommendation.isBundledSpecial || recommendation.requiredUnits <= 0) {
    return null;
  }
  const units = Math.max(1, Math.round(proposedUnits));
  if (units <= recommendation.remainingUnits) {
    return null;
  }

  const label = SPECIAL_RIDE_CATEGORY_LABELS[category as BundledSpecialRideCategory];
  const excessUnits = units - recommendation.remainingUnits;
  if (recommendation.remainingUnits === 0) {
    return {
      exceeded: true,
      excessUnits,
      message: `Hinweis: Alle ${recommendation.requiredUnits} gesetzlich vorgeschriebenen ${label}-Einheiten sind bereits absolviert oder eingeplant (${units} zusätzliche Einh. würden das Pflicht-Soll überschreiten).`,
    };
  }

  return {
    exceeded: true,
    excessUnits,
    message: `Hinweis: Es ${
      recommendation.remainingUnits === 1 ? 'ist nur noch 1' : `sind nur noch ${recommendation.remainingUnits}`
    } offene ${label}-Einheit${recommendation.remainingUnits === 1 ? '' : 'en'} übrig – mit ${units} Einh. (${
      units * 45
    } Min.) würden ${excessUnits} Einh. über dem Pflicht-Soll liegen.`,
  };
}
