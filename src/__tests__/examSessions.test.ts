import { describe, expect, it } from 'vitest';
import { getBillingRideCategoryLabel } from '../domain/billingSyncExport';
import {
  buildExamSessionRunSheetHtml,
  computeExamBlockSchedule,
  evaluateExamVehicleCompliance,
  getDefaultExamDurationMin,
} from '../domain/examSessions';
import type { ExamSessionDto } from '../types/api';

function makeSessionFixture(): ExamSessionDto {
  return {
    id: 'sess-1',
    schoolId: 'sch-1',
    instructorId: 'inst-1',
    instructorName: 'Max Fahrlehrer',
    vehicleId: 'v-1',
    vehicleCode: 'SR-SW 1',
    vehicleLabel: 'VW Golf Schaltwagen',
    vehicleType: 'car_manual',
    vehicleTransmission: 'manual',
    secondaryVehicleId: null,
    secondaryVehicleCode: null,
    secondaryVehicleLabel: null,
    secondaryVehicleType: null,
    examDate: '2026-12-15',
    examLocationLabel: 'TÜV <Straubing> & Nord',
    examLocationAddress: 'Chamer Str. 10, 94315 Straubing',
    examLocationLat: 48.881,
    examLocationLng: 12.574,
    notes: 'Bitte B197-Nachweise & Warnwesten einstecken',
    createdAt: '2026-12-05T14:00:00.000Z',
    slots: [
      {
        examRideId: 'r-ex-1',
        warmUpRideId: 'r-wu-1',
        studentId: 'stu-1',
        studentName: 'Anna <Muster> & Sohn',
        licenseClass: 'B197',
        practicalExamStatus: 'scheduled',
        practicalExamFailedAt: null,
        examStartTime: '08:30',
        examEndTime: '09:25',
        examDurationMin: 55,
        examStatus: 'locked',
        billableExamFee: true,
        postExamDropoffLabel: 'TÜV <Straubing> & Nord',
        postExamDropoffAddress: 'Chamer Str. 10, 94315 Straubing',
        warmUpStartTime: '07:35',
        warmUpEndTime: '08:20',
        warmUpDurationMin: 45,
        warmUpPickupLabel: 'TÜV <Straubing> & Nord',
        warmUpPickupAddress: 'Chamer Str. 10, 94315 Straubing',
        warmUpStatus: 'locked',
      },
      {
        examRideId: 'r-ex-2',
        warmUpRideId: 'r-wu-2',
        studentId: 'stu-2',
        studentName: 'Lukas Beispiel',
        licenseClass: 'B',
        practicalExamStatus: 'scheduled',
        practicalExamFailedAt: null,
        examStartTime: '09:30',
        examEndTime: '10:25',
        examDurationMin: 55,
        examStatus: 'locked',
        billableExamFee: true,
        postExamDropoffLabel: 'Filiale Stadtmitte',
        postExamDropoffAddress: 'Stadtplatz 1, 94315 Straubing',
        warmUpStartTime: '06:40',
        warmUpEndTime: '07:25',
        warmUpDurationMin: 45,
        warmUpPickupLabel: 'Wohnort Lukas Beispiel',
        warmUpPickupAddress: 'Ringstr. 4, 94315 Straubing',
        warmUpStatus: 'locked',
      },
    ],
  };
}

describe('frontend examSessions domain', () => {
  it('computes default exam durations by license class', () => {
    expect(getDefaultExamDurationMin('B')).toBe(55);
    expect(getDefaultExamDurationMin('B197')).toBe(55);
    expect(getDefaultExamDurationMin('BE')).toBe(55);
    expect(getDefaultExamDurationMin('A')).toBe(70);
    expect(getDefaultExamDurationMin('A2')).toBe(70);
    expect(getDefaultExamDurationMin('AM')).toBe(30);
  });

  it('detects B78 automatic trap, insufficient B197 manual units, missing BE trailer, and 14-day cooldown', () => {
    const autoVeh = {
      id: 'v-auto',
      code: 'SR-AU 1',
      label: 'VW ID.3',
      vehicleType: 'car_automatic' as const,
      transmission: 'automatic' as const,
    };
    const manualVeh = {
      id: 'v-man',
      code: 'SR-SW 1',
      label: 'VW Golf',
      vehicleType: 'car_manual' as const,
      transmission: 'manual' as const,
    };

    const autoWarnings = evaluateExamVehicleCompliance({
      candidates: [
        {
          student: {
            id: 's1',
            fullName: 'Max B-Schalter',
            licenseClass: 'B',
            practicalExamStatus: 'scheduled',
            practicalExamFailedAt: null,
            completedRegularUnits: 12,
          },
          includeWarmUp: true,
          warmUpDurationMin: 45,
        },
        {
          student: {
            id: 's2',
            fullName: 'Mia Cooldown',
            licenseClass: 'B78',
            practicalExamStatus: 'failed',
            practicalExamFailedAt: '2026-12-05',
            completedRegularUnits: 14,
          },
          includeWarmUp: false,
        },
      ],
      vehicle: autoVeh,
      examDate: '2026-12-12',
    });

    expect(autoWarnings.map((w) => w.code)).toEqual([
      'B_ON_AUTOMATIC',
      'RETAKE_COOLDOWN_VIOLATION',
    ]);

    const b197Warnings = evaluateExamVehicleCompliance({
      candidates: [
        {
          student: {
            id: 's3',
            fullName: 'Lisa B197',
            licenseClass: 'B197',
            practicalExamStatus: 'scheduled',
            practicalExamFailedAt: null,
            completedRegularUnits: 15,
          },
          includeWarmUp: true,
          warmUpDurationMin: 45,
          existingManualUnitsCompletedAndPlanned: 7,
        },
        {
          student: {
            id: 's4',
            fullName: 'Tom Anhänger',
            licenseClass: 'BE',
            practicalExamStatus: 'scheduled',
            practicalExamFailedAt: null,
            completedRegularUnits: 2,
          },
          includeWarmUp: false,
        },
      ],
      vehicle: manualVeh,
      secondaryVehicle: null,
      examDate: '2026-12-20',
      b197RequiredManualUnits: 10,
    });

    expect(b197Warnings.map((w) => w.code)).toEqual([
      'B197_MANUAL_UNITS_INSUFFICIENT',
      'BE_TRAILER_MISSING',
    ]);
  });

  it('auto-reschedules colliding warm-up rides for back-to-back exams cleanly', () => {
    const res = computeExamBlockSchedule([
      {
        studentId: 's1',
        studentName: 'Anna',
        examStartTime: '08:30',
        examEndTime: '09:25',
        includeWarmUp: true,
        warmUpDurationMin: 45,
        warmUpBufferMin: 10,
      },
      {
        studentId: 's2',
        studentName: 'Lukas',
        examStartTime: '09:30',
        examEndTime: '10:25',
        includeWarmUp: true,
        warmUpDurationMin: 45,
        warmUpBufferMin: 10,
      },
    ]);

    expect(res.hasExamOverlap).toBe(false);
    expect(res.hasWarmUpConflict).toBe(false);
    expect(res.items[0].warmUpStartTime).toBe('07:35');
    expect(res.items[0].warmUpEndTime).toBe('08:20');
    expect(res.items[0].wasRescheduled).toBe(false);
    expect(res.items[1].warmUpStartTime).toBe('06:40');
    expect(res.items[1].warmUpEndTime).toBe('07:25');
    expect(res.items[1].wasRescheduled).toBe(true);
  });

  it('renders XSS-safe A4 portrait Laufzettel HTML and labels billable exam fee in billing sync', () => {
    const html = buildExamSessionRunSheetHtml(makeSessionFixture(), 'Fahrschule <Alpha> & Beta');
    expect(html).toContain('@page { size: A4 portrait; margin: 12mm; }');
    expect(html).toContain('Fahrschule &lt;Alpha&gt; &amp; Beta');
    expect(html).toContain('TÜV &lt;Straubing&gt; &amp; Nord');
    expect(html).toContain('Anna &lt;Muster&gt; &amp; Sohn');
    expect(html).toContain('07:35–08:20');
    expect(html).toContain('08:30–09:25');
    expect(html).toContain('Personalausweis/Reisepass');
    expect(html).not.toContain('<script');

    expect(
      getBillingRideCategoryLabel({
        status: 'completed',
        category: 'practical_exam',
        billableExamFee: true,
      }),
    ).toBe('Vorstellung zur praktischen Prüfung');
    expect(
      getBillingRideCategoryLabel({
        status: 'completed',
        category: 'practical_exam',
        billableExamFee: false,
      }),
    ).toBe('Praktische Prüfung');
  });
});
