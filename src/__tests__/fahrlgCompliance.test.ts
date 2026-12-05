import { describe, expect, it } from 'vitest';
import {
  DEFAULT_FAHRLG_COMPLIANCE_CONFIG,
  FAHRLG_LEGAL_MAX_DAILY_MINUTES,
  evaluateInstructorDayFahrlg,
  isStudentArchivedOrPassed,
  isStudentTrainingActive,
  resolveFahrlgComplianceConfig,
} from '../domain/fahrlgCompliance';
import {
  buildFahrlgProtocolCsv,
  buildFahrlgProtocolPrintHtml,
} from '../domain/fahrlgProtocolExport';
import type { FahrlgProtocolReportDto } from '../types/api';

describe('Client FahrlG § 28 & ArbZG compliance evaluation & export', () => {
  it('caps school config at 495 min when enforceFahrlgLimit is enabled and evaluates traffic lights', () => {
    const cfg = resolveFahrlgComplianceConfig({
      enforceFahrlgLimit: true,
      maxDailyPracticalMinutes: 600,
      fahrlgEnforcementMode: 'strict_block',
      countPracticalExamsIn495Limit: true,
      mandatoryBreakAfterMinutes: 360,
      mandatoryBreakDurationMinutes: 30,
      mandatoryBreakLongAfterMinutes: 540,
      mandatoryBreakLongDurationMinutes: 45,
    });
    expect(cfg.maxDailyPracticalMinutes).toBe(FAHRLG_LEGAL_MAX_DAILY_MINUTES);

    const yellow = evaluateInstructorDayFahrlg({
      instructorId: 'inst-1',
      date: '2026-12-08',
      rides: [
        {
          id: 'r1',
          instructorId: 'inst-1',
          date: '2026-12-08',
          startTime: '08:00',
          endTime: '11:45',
          durationMin: 225,
          category: 'regular',
          status: 'confirmed',
        },
        {
          id: 'r2',
          instructorId: 'inst-1',
          date: '2026-12-08',
          startTime: '12:15',
          endTime: '15:15',
          durationMin: 180,
          category: 'overland',
          status: 'locked',
        },
      ],
      config: cfg,
    });

    expect(yellow.practicalMinutes).toBe(405);
    expect(yellow.limitExceeded).toBe(false);
    expect(yellow.breakViolation).toBe(false);
    expect(yellow.qualifyingBreakMinutes).toBe(30);
    expect(yellow.trafficLight).toBe('warning');

    const redNoBreak = evaluateInstructorDayFahrlg({
      instructorId: 'inst-1',
      date: '2026-12-08',
      rides: [
        {
          id: 'r1',
          instructorId: 'inst-1',
          date: '2026-12-08',
          startTime: '08:00',
          endTime: '11:45',
          durationMin: 225,
          status: 'confirmed',
        },
        {
          id: 'r2',
          instructorId: 'inst-1',
          date: '2026-12-08',
          startTime: '11:55',
          endTime: '14:55',
          durationMin: 180,
          status: 'confirmed',
        },
      ],
      config: cfg,
    });
    // 10 min gap does not qualify as ArbZG >= 15 min break -> > 360 consecutive min & deficit
    expect(redNoBreak.qualifyingBreakMinutes).toBe(0);
    expect(redNoBreak.breakViolation).toBe(true);
    expect(redNoBreak.trafficLight).toBe('critical');
  });

  it('distinguishes active vs archived/passed students uniformly', () => {
    expect(
      isStudentTrainingActive({
        isActive: true,
        studentStatus: 'active',
        trainingStatus: 'active',
      }),
    ).toBe(true);
    expect(
      isStudentTrainingActive({
        isActive: true,
        studentStatus: 'active',
        trainingStatus: 'paused',
      }),
    ).toBe(false);
    expect(
      isStudentArchivedOrPassed({
        isActive: true,
        studentStatus: 'active',
        trainingStatus: 'passed',
      }),
    ).toBe(true);
    expect(
      isStudentArchivedOrPassed({
        isActive: false,
        studentStatus: 'active',
        trainingStatus: 'active',
      }),
    ).toBe(true);
  });

  it('builds formula-injection-safe CSV and printable A4 HTML for the monthly protocol', () => {
    const report: FahrlgProtocolReportDto = {
      schoolId: 'sch-1',
      schoolName: 'Fahrschule =EVIL() & Co',
      generatedAt: '2026-12-05T12:00:00Z',
      filters: {
        month: '2026-12',
        startDate: '2026-12-01',
        endDate: '2026-12-31',
        instructorId: null,
      },
      complianceConfig: DEFAULT_FAHRLG_COMPLIANCE_CONFIG,
      summary: {
        activeDaysCount: 1,
        totalPracticalMinutes: 450,
        totalPracticalUnits: 10,
        limitViolationDaysCount: 0,
        breakViolationDaysCount: 0,
        maxDailyMinutesObserved: 450,
        compliantDaysCount: 1,
      },
      instructors: [
        {
          instructorId: 'inst-1',
          instructorName: '=CMD|calc',
          activeDaysCount: 1,
          totalPracticalMinutes: 450,
          totalPracticalUnits: 10,
          totalExamMinutes: 0,
          limitViolationDaysCount: 0,
          breakViolationDaysCount: 0,
          maxDailyMinutesObserved: 450,
        },
      ],
      days: [
        {
          date: '2026-12-04',
          instructorId: 'inst-1',
          instructorName: '+SUM(A1:A2)',
          practicalMinutes: 450,
          practicalUnits: 10,
          examMinutes: 0,
          warmUpMinutes: 0,
          rideCount: 5,
          firstStartTime: '08:00',
          lastEndTime: '16:15',
          qualifyingBreakMinutes: 45,
          longestBreakMinutes: 45,
          requiredBreakMinutes: 30,
          maxConsecutiveMinutes: 270,
          limitExceeded: false,
          breakViolation: false,
          trafficLight: 'warning',
          notes: [],
        },
      ],
    };

    const csv = buildFahrlgProtocolCsv(report);
    expect(csv.startsWith('\uFEFF')).toBe(true);
    expect(csv).toContain("'+SUM(A1:A2)");
    expect(csv).toContain('04.12.2026');
    expect(csv).toContain('450');

    const html = buildFahrlgProtocolPrintHtml(report);
    expect(html).toContain('§ 28 FahrlG &amp; ArbZG');
    expect(html).toContain('Fahrschule =EVIL() &amp; Co');
    expect(html).toContain('04.12.2026');
    expect(html).not.toContain('<script');
  });
});
