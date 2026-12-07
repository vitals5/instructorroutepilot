import { describe, expect, it } from 'vitest';
import {
  evaluateExamMilestoneWarnings,
  evaluateExamVehicleCompliance,
} from '../domain/examSessions';
import { computeStudentTrainingProgress } from '../domain/trainingProgress';
import type { StudentDto } from '../types/api';

function makeStudent(overrides: Partial<StudentDto> = {}): StudentDto {
  return {
    id: 'stu-1',
    instructorId: 'inst-1',
    email: 'mia@example.de',
    hasLogin: true,
    fullName: 'Mia Becker',
    shortCode: 'MB',
    phone: null,
    homeStreet: 'Hauptstr. 1',
    homePostalCode: '94315',
    homeCity: 'Straubing',
    homeLat: 48.88,
    homeLng: 12.57,
    defaultBranchId: 'br-1',
    licenseClass: 'B197',
    completedLessonsCount: 8,
    completedRegularUnits: 8,
    completedOverlandUnits: 3,
    completedHighwayUnits: 2,
    completedNightUnits: 1,
    completedSpecialUnits: 0,
    b197SwitchAtLesson: 11,
    vehicleOverrideId: null,
    secondaryVehicleOverrideId: null,
    transmissionOverride: null,
    desiredLessonsPerWeek: 2,
    lessonDurationMin: 45,
    studentStatus: 'active',
    notes: null,
    isActive: true,
    availabilities: [],
    nextLessonVehicle: {
      vehicleId: 'v-manual',
      vehicleCode: 'SR-RP 1',
      vehicleLabel: 'VW Golf',
      secondaryVehicleId: null,
      secondaryVehicleCode: null,
      secondaryVehicleLabel: null,
      transmission: 'manual',
      source: 'class_rule',
      reason: 'Schaltwagen',
    },
    requiredSpecialUnits: {
      overland: 5,
      highway: 4,
      night: 3,
      specialClass: 0,
    },
    theoryExamPassed: true,
    theoryExamPassedDate: '2026-11-18',
    basicTrainingCompleted: true,
    examReadinessApproved: true,
    estimatedRemainingRegularUnits: 3,
    b197ManualUnitsCompleted: 6,
    b197ManualUnitsTarget: 10,
    ...overrides,
  };
}

describe('computeStudentTrainingProgress (v2.14.0)', () => {
  it('computes 4-row training progress including B197 manual units and remaining units', () => {
    const summary = computeStudentTrainingProgress(makeStudent());
    expect(summary.theoryPassed).toBe(true);
    expect(summary.theoryRowText).toContain('Bestanden');
    expect(summary.theoryRowText).toContain('18.11.2026');
    expect(summary.specialTotalDone).toBe(6);
    expect(summary.specialTotalTarget).toBe(12);
    expect(summary.specialRowText).toContain('6/12');
    expect(summary.isB197).toBe(true);
    expect(summary.b197ManualDone).toBe(6);
    expect(summary.b197ManualTarget).toBe(10);
    expect(summary.basicOrB197RowText).toContain('6/10 Std.');
    expect(summary.examReadinessApproved).toBe(true);
    expect(summary.estimatedRemainingRegularUnits).toBe(3);
    expect(summary.readinessRowText).toContain('Prüfungsreife freigegeben');
    expect(summary.readinessRowText).toContain('3 Rest-Übungsstd.');
  });

  it('shows open milestones accurately for non-B197 classes', () => {
    const summary = computeStudentTrainingProgress(
      makeStudent({
        licenseClass: 'B',
        theoryExamPassed: false,
        theoryExamPassedDate: null,
        basicTrainingCompleted: false,
        examReadinessApproved: false,
        estimatedRemainingRegularUnits: 7,
      }),
    );
    expect(summary.theoryPassed).toBe(false);
    expect(summary.theoryRowText).toBe('Noch offen');
    expect(summary.isB197).toBe(false);
    expect(summary.basicOrB197RowText).toContain('Grundausbildung offen');
    expect(summary.examReadinessApproved).toBe(false);
    expect(summary.readinessRowText).toContain('Noch in Ausbildung');
    expect(summary.readinessRowText).toContain('7 Rest-Übungsstd.');
  });
});

describe('evaluateExamMilestoneWarnings & compliance (v2.14.0)', () => {
  it('emits non-blocking milestone warnings when theory or readiness is explicitly false', () => {
    const warnings = evaluateExamMilestoneWarnings({
      id: 'stu-2',
      fullName: 'Noah Weber',
      theoryExamPassed: false,
      examReadinessApproved: false,
    });
    expect(warnings.map((w) => w.code)).toEqual([
      'THEORY_EXAM_NOT_PASSED',
      'EXAM_READINESS_NOT_APPROVED',
    ]);
    expect(warnings.every((w) => w.severity === 'warning')).toBe(true);
  });

  it('includes milestone warnings inside evaluateExamVehicleCompliance for unapproved candidates', () => {
    const stu = makeStudent({
      licenseClass: 'B',
      theoryExamPassed: false,
      examReadinessApproved: false,
      practicalExamStatus: 'scheduled',
      practicalExamFailedAt: null,
    });
    const warnings = evaluateExamVehicleCompliance({
      candidates: [{ student: stu, includeWarmUp: true, warmUpDurationMin: 45 }],
      vehicle: {
        id: 'v-manual',
        code: 'SR-RP 1',
        label: 'Golf',
        vehicleType: 'car_manual',
        transmission: 'manual',
      },
      examDate: '2026-12-20',
    });
    expect(warnings.map((w) => w.code)).toContain('THEORY_EXAM_NOT_PASSED');
    expect(warnings.map((w) => w.code)).toContain('EXAM_READINESS_NOT_APPROVED');
  });
});
