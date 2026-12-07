import type {
  LicenseClass,
  SpecialRideCounts,
  SpecialRideTargets,
  StudentDto,
  StudentPortalProfile,
} from '../types/api';
import { formatDateDe } from './dateUtils';
import { getRequiredSpecialUnits } from './trainingRules';

export interface StudentTrainingProgressInput {
  licenseClass: LicenseClass;
  completedLessonsCount?: number;
  completedRegularUnits?: number;
  completedOverlandUnits?: number;
  completedHighwayUnits?: number;
  completedNightUnits?: number;
  completedSpecialUnits?: number;
  completedCounts?: SpecialRideCounts;
  requiredSpecialUnits?: SpecialRideTargets;
  theoryExamPassed?: boolean;
  theoryExamPassedDate?: string | null;
  basicTrainingCompleted?: boolean;
  examReadinessApproved?: boolean;
  estimatedRemainingRegularUnits?: number;
  b197ManualUnitsCompleted?: number;
  b197ManualUnitsTarget?: number;
}

export interface StudentTrainingProgressSummary {
  theoryPassed: boolean;
  theoryDateLabel: string | null;
  theoryRowText: string;
  specialOverland: { done: number; target: number };
  specialHighway: { done: number; target: number };
  specialNight: { done: number; target: number };
  specialTotalDone: number;
  specialTotalTarget: number;
  specialRowText: string;
  basicTrainingCompleted: boolean;
  isB197: boolean;
  b197ManualDone: number;
  b197ManualTarget: number;
  basicOrB197RowText: string;
  examReadinessApproved: boolean;
  estimatedRemainingRegularUnits: number;
  completedRegularUnits: number;
  readinessRowText: string;
}

export function computeStudentTrainingProgress(
  student: StudentDto | StudentPortalProfile | StudentTrainingProgressInput,
): StudentTrainingProgressSummary {
  const reqSpecial = student.requiredSpecialUnits ?? getRequiredSpecialUnits(student.licenseClass);
  const completedCounts =
    'completedCounts' in student && student.completedCounts ? student.completedCounts : null;

  const overlandDone =
    completedCounts?.overland ??
    ('completedOverlandUnits' in student ? Number(student.completedOverlandUnits ?? 0) : 0);
  const highwayDone =
    completedCounts?.highway ??
    ('completedHighwayUnits' in student ? Number(student.completedHighwayUnits ?? 0) : 0);
  const nightDone =
    completedCounts?.night ??
    ('completedNightUnits' in student ? Number(student.completedNightUnits ?? 0) : 0);
  const completedRegularUnits =
    completedCounts?.regular ??
    ('completedRegularUnits' in student && student.completedRegularUnits !== undefined
      ? Number(student.completedRegularUnits)
      : Number(student.completedLessonsCount ?? 0));

  const specialTotalTarget = reqSpecial.overland + reqSpecial.highway + reqSpecial.night;
  const specialTotalDone =
    Math.min(overlandDone, reqSpecial.overland) +
    Math.min(highwayDone, reqSpecial.highway) +
    Math.min(nightDone, reqSpecial.night);

  const theoryPassed = Boolean(student.theoryExamPassed);
  const theoryDateLabel =
    theoryPassed && student.theoryExamPassedDate
      ? formatDateDe(student.theoryExamPassedDate)
      : null;
  const theoryRowText = theoryPassed
    ? theoryDateLabel
      ? `Bestanden (${theoryDateLabel})`
      : 'Bestanden'
    : 'Noch offen';

  const specialParts: string[] = [];
  if (reqSpecial.overland > 0) specialParts.push(`ÜL ${overlandDone}/${reqSpecial.overland}`);
  if (reqSpecial.highway > 0) specialParts.push(`AB ${highwayDone}/${reqSpecial.highway}`);
  if (reqSpecial.night > 0) specialParts.push(`NF ${nightDone}/${reqSpecial.night}`);
  const specialRowText =
    specialTotalTarget > 0
      ? `${specialTotalDone}/${specialTotalTarget} (${specialParts.join(' · ')})`
      : 'Keine Pflicht-Sonderfahrten';

  const basicTrainingCompleted = Boolean(student.basicTrainingCompleted);
  const isB197 = student.licenseClass === 'B197';
  const b197ManualDone = Number(student.b197ManualUnitsCompleted ?? 0);
  const b197ManualTarget = Math.max(1, Number(student.b197ManualUnitsTarget ?? 10));

  const basicLabel = basicTrainingCompleted ? 'Grundausbildung abgeschlossen' : 'Grundausbildung offen';
  const basicOrB197RowText = isB197
    ? `${basicLabel} · B197-Schaltanteil ${b197ManualDone}/${b197ManualTarget} Std.`
    : `${basicLabel} · ${completedRegularUnits} Übungsstd.`;

  const examReadinessApproved = Boolean(student.examReadinessApproved);
  const estimatedRemainingRegularUnits = Math.max(
    0,
    Number(student.estimatedRemainingRegularUnits ?? 0),
  );
  const readinessRowText = `${
    examReadinessApproved ? 'Prüfungsreife freigegeben' : 'Noch in Ausbildung'
  } · ca. ${estimatedRemainingRegularUnits} Rest-Übungsstd.`;

  return {
    theoryPassed,
    theoryDateLabel,
    theoryRowText,
    specialOverland: { done: overlandDone, target: reqSpecial.overland },
    specialHighway: { done: highwayDone, target: reqSpecial.highway },
    specialNight: { done: nightDone, target: reqSpecial.night },
    specialTotalDone,
    specialTotalTarget,
    specialRowText,
    basicTrainingCompleted,
    isB197,
    b197ManualDone,
    b197ManualTarget,
    basicOrB197RowText,
    examReadinessApproved,
    estimatedRemainingRegularUnits,
    completedRegularUnits,
    readinessRowText,
  };
}
