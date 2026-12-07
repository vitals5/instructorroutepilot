import { describe, expect, it } from 'vitest';
import { extractSlotSwapOfferTokenFromUrl } from '../domain/authRoute';
import {
  COMPETENCY_STATUS_META,
  DEFAULT_COMPETENCY_AREAS,
  evaluateStudentCompetencySummary,
} from '../domain/competencies';
import { STATUS_LABELS } from '../domain/exporters';
import { isRideActiveStatus } from '../domain/trainingRules';
import type { StudentCompetencyCheckDto } from '../types/api';

function makeCheck(
  key: string,
  status: 'red' | 'yellow' | 'green',
): StudentCompetencyCheckDto {
  return {
    schoolId: 'school-1',
    studentId: 'stu-1',
    competencyKey: key,
    status,
  };
}

describe('Auto-Slot-Tausch, Prüfungsreife-Checkliste & Wochenbriefing (Frontend)', () => {
  it('treats cancelled_free as inactive and labels it clearly', () => {
    expect(isRideActiveStatus('cancelled_free')).toBe(false);
    expect(STATUS_LABELS.cancelled_free).toContain('Kostenfrei');
  });

  it('extracts slot_swap_offer tokens from query and hash URLs', () => {
    expect(
      extractSlotSwapOfferTokenFromUrl({
        search: '?slot_swap_offer=tok-query-123',
        hash: '',
      }),
    ).toBe('tok-query-123');
    expect(
      extractSlotSwapOfferTokenFromUrl({
        search: '',
        hash: '#/slot-swap-offer?token=tok-hash-456',
      }),
    ).toBe('tok-hash-456');
    expect(extractSlotSwapOfferTokenFromUrl({ search: '', hash: '#/calendar' })).toBeNull();
  });

  it('evaluates 6 default competency areas and gates exam readiness suggestion on green + special rides + B197', () => {
    expect(DEFAULT_COMPETENCY_AREAS).toHaveLength(6);
    expect(COMPETENCY_STATUS_META.green.shortLabel).toBe('Grün');

    const partial = evaluateStudentCompetencySummary({
      licenseClass: 'B197',
      completedOverlandUnits: 5,
      completedHighwayUnits: 4,
      completedNightUnits: 3,
      b197ManualUnitsCompleted: 10,
      b197ManualUnitsTarget: 10,
      examReadinessApproved: false,
      competencyChecks: [
        makeCheck('vehicle_control', 'green'),
        makeCheck('basic_maneuvers', 'green'),
        makeCheck('city_right_of_way', 'yellow'),
      ],
    });
    expect(partial.greenCount).toBe(2);
    expect(partial.yellowCount).toBe(1);
    expect(partial.redCount).toBe(3);
    expect(partial.allCompetenciesGreen).toBe(false);
    expect(partial.suggestExamReadinessApproval).toBe(false);

    const allGreenChecks = DEFAULT_COMPETENCY_AREAS.map((a) => makeCheck(a.key, 'green'));
    const missingB197 = evaluateStudentCompetencySummary({
      licenseClass: 'B197',
      completedOverlandUnits: 5,
      completedHighwayUnits: 4,
      completedNightUnits: 3,
      b197ManualUnitsCompleted: 6,
      b197ManualUnitsTarget: 10,
      examReadinessApproved: false,
      competencyChecks: allGreenChecks,
    });
    expect(missingB197.allCompetenciesGreen).toBe(true);
    expect(missingB197.b197ManualComplete).toBe(false);
    expect(missingB197.suggestExamReadinessApproval).toBe(false);

    const missingNight = evaluateStudentCompetencySummary({
      licenseClass: 'B',
      completedOverlandUnits: 5,
      completedHighwayUnits: 4,
      completedNightUnits: 2,
      examReadinessApproved: false,
      competencyChecks: allGreenChecks,
    });
    expect(missingNight.specialRidesComplete).toBe(false);
    expect(missingNight.suggestExamReadinessApproval).toBe(false);

    const readyToSuggest = evaluateStudentCompetencySummary({
      licenseClass: 'B197',
      completedOverlandUnits: 5,
      completedHighwayUnits: 4,
      completedNightUnits: 3,
      b197ManualUnitsCompleted: 10,
      b197ManualUnitsTarget: 10,
      examReadinessApproved: false,
      competencyChecks: allGreenChecks,
    });
    expect(readyToSuggest.allCompetenciesGreen).toBe(true);
    expect(readyToSuggest.specialRidesComplete).toBe(true);
    expect(readyToSuggest.b197ManualComplete).toBe(true);
    expect(readyToSuggest.suggestExamReadinessApproval).toBe(true);
    expect(readyToSuggest.missingRequirements).toEqual([]);

    const alreadyApproved = evaluateStudentCompetencySummary({
      licenseClass: 'B197',
      completedOverlandUnits: 5,
      completedHighwayUnits: 4,
      completedNightUnits: 3,
      b197ManualUnitsCompleted: 10,
      b197ManualUnitsTarget: 10,
      examReadinessApproved: true,
      competencyChecks: allGreenChecks,
    });
    expect(alreadyApproved.suggestExamReadinessApproval).toBe(false);
  });
});
