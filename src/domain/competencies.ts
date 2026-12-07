import type {
  CompetencyAreaConfigDto,
  CompetencyStatus,
  LicenseClass,
  SpecialRideTargets,
  StudentCompetencyCheckDto,
  StudentCompetencySummaryDto,
} from '../types/api';
import { getRequiredSpecialUnits } from './trainingRules';

export const DEFAULT_COMPETENCY_AREAS: readonly CompetencyAreaConfigDto[] = [
  {
    key: 'vehicle_control',
    label: 'Fahrzeugbeherrschung & Anfahren / Schalten',
    description: 'inkl. Technik-Kontrolle / Abfahrtskontrolle, Kuppeln, Lenken & Blickführung',
  },
  {
    key: 'basic_maneuvers',
    label: 'Grundfahraufgaben',
    description: 'Einparken längs/quer, Rückwärtsfahren, Umkehren, Gefahrbremsung',
  },
  {
    key: 'city_right_of_way',
    label: 'Innerorts & Vorfahrt / Rechts-vor-Links / Kreisverkehr',
    description: 'Beobachtung, Abbiegen, Verkehrszeichen, Fußgänger & Radfahrer',
  },
  {
    key: 'overland',
    label: 'Überlandfahrt & angepasste Geschwindigkeit / Kurventechnik',
    description: 'Blickführung, Sicherheitsabstand außerorts & sicheres Überholen',
  },
  {
    key: 'highway',
    label: 'Autobahn & Kraftfahrstraße',
    description: 'Einfädeln, Überholen, Sicherheitsabstand & Richtgeschwindigkeit',
  },
  {
    key: 'exam_simulation',
    label: 'Prüfungssimulation / Selbstständiges Fahren nach Wegweisern',
    description: 'Prüfungsstrecken, Navigationsfahren & ruhige Routine',
  },
] as const;

export const COMPETENCY_STATUS_META: Record<
  CompetencyStatus,
  {
    label: string;
    shortLabel: string;
    badgeClass: string;
    activeButtonClass: string;
    dotClass: string;
  }
> = {
  red: {
    label: 'Noch üben / unsicher',
    shortLabel: 'Rot',
    badgeClass: 'bg-rose-50 text-rose-800 ring-1 ring-rose-200',
    activeButtonClass: 'bg-rose-600 text-white border-rose-700 shadow-2xs',
    dotClass: 'bg-rose-500',
  },
  yellow: {
    label: 'Im Aufbau / fast sicher',
    shortLabel: 'Gelb',
    badgeClass: 'bg-amber-50 text-amber-800 ring-1 ring-amber-200',
    activeButtonClass: 'bg-amber-500 text-white border-amber-600 shadow-2xs',
    dotClass: 'bg-amber-400',
  },
  green: {
    label: 'Prüfungsreif / sicher beherrscht',
    shortLabel: 'Grün',
    badgeClass: 'bg-emerald-50 text-emerald-800 ring-1 ring-emerald-200',
    activeButtonClass: 'bg-emerald-600 text-white border-emerald-700 shadow-2xs',
    dotClass: 'bg-emerald-500',
  },
};

export interface EvaluateCompetencySummaryInput {
  licenseClass: LicenseClass;
  completedOverlandUnits?: number;
  completedHighwayUnits?: number;
  completedNightUnits?: number;
  completedSpecialUnits?: number;
  completedCounts?: {
    overland?: number;
    highway?: number;
    night?: number;
    specialClass?: number;
  };
  requiredSpecialUnits?: SpecialRideTargets;
  examReadinessApproved?: boolean;
  b197ManualUnitsCompleted?: number;
  b197ManualUnitsTarget?: number;
  competencyChecks?: StudentCompetencyCheckDto[];
}

export function evaluateStudentCompetencySummary(
  student: EvaluateCompetencySummaryInput,
  areas: readonly CompetencyAreaConfigDto[] = DEFAULT_COMPETENCY_AREAS,
  checksOverride?: StudentCompetencyCheckDto[],
): StudentCompetencySummaryDto {
  const effectiveAreas = areas.length > 0 ? areas : DEFAULT_COMPETENCY_AREAS;
  const checks = checksOverride ?? student.competencyChecks ?? [];
  const statusByKey = new Map<string, CompetencyStatus>();
  for (const c of checks) {
    statusByKey.set(c.competencyKey, c.status);
  }

  let greenCount = 0;
  let yellowCount = 0;
  let redCount = 0;
  const openAreas: string[] = [];

  for (const area of effectiveAreas) {
    const st = statusByKey.get(area.key) ?? 'red';
    if (st === 'green') {
      greenCount += 1;
    } else if (st === 'yellow') {
      yellowCount += 1;
      openAreas.push(area.label);
    } else {
      redCount += 1;
      openAreas.push(area.label);
    }
  }

  const totalCount = effectiveAreas.length;
  const allCompetenciesGreen = totalCount > 0 && greenCount === totalCount;

  const req = student.requiredSpecialUnits ?? getRequiredSpecialUnits(student.licenseClass);
  const overlandDone = Number(
    student.completedCounts?.overland ?? student.completedOverlandUnits ?? 0,
  );
  const highwayDone = Number(
    student.completedCounts?.highway ?? student.completedHighwayUnits ?? 0,
  );
  const nightDone = Number(
    student.completedCounts?.night ?? student.completedNightUnits ?? 0,
  );
  const specialClassDone = Number(
    student.completedCounts?.specialClass ?? student.completedSpecialUnits ?? 0,
  );

  const missingRequirements: string[] = [];
  if (overlandDone < req.overland) {
    missingRequirements.push(`Überlandfahrten (${overlandDone}/${req.overland})`);
  }
  if (highwayDone < req.highway) {
    missingRequirements.push(`Autobahnfahrten (${highwayDone}/${req.highway})`);
  }
  if (nightDone < req.night) {
    missingRequirements.push(`Nachtfahrten (${nightDone}/${req.night})`);
  }
  if (specialClassDone < req.specialClass) {
    missingRequirements.push(`Klassen-Sonderfahrten (${specialClassDone}/${req.specialClass})`);
  }

  const specialRidesComplete =
    overlandDone >= req.overland &&
    highwayDone >= req.highway &&
    nightDone >= req.night &&
    specialClassDone >= req.specialClass;

  const b197Target = Math.max(1, Number(student.b197ManualUnitsTarget ?? 10));
  const b197Done = Number(student.b197ManualUnitsCompleted ?? 0);
  const b197ManualComplete = student.licenseClass !== 'B197' || b197Done >= b197Target;
  if (!b197ManualComplete) {
    missingRequirements.push(`B197-Schaltanteil (${b197Done}/${b197Target} Std.)`);
  }

  if (!allCompetenciesGreen) {
    missingRequirements.push(
      `Kompetenz-Check (${greenCount}/${totalCount} auf Grün${
        openAreas.length > 0
          ? `: ${openAreas.slice(0, 2).join(', ')}${openAreas.length > 2 ? '…' : ''}`
          : ''
      })`,
    );
  }

  const suggestExamReadinessApproval =
    !Boolean(student.examReadinessApproved) &&
    allCompetenciesGreen &&
    specialRidesComplete &&
    b197ManualComplete;

  return {
    greenCount,
    yellowCount,
    redCount,
    totalCount,
    allCompetenciesGreen,
    specialRidesComplete,
    b197ManualComplete,
    suggestExamReadinessApproval,
    missingRequirements,
  };
}
