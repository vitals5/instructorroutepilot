import { describe, expect, it } from 'vitest';
import {
  computeStudentB197Progress,
  DEFAULT_B197_REQUIRED_MINUTES,
  resolveB197GuardConfig,
  validateB197TestDriveEligibility,
} from '../domain/b197Progress';
import { buildB197Anlage7CertificateHtml } from '../domain/b197CertificateExport';
import {
  loadAllB197ProgressSnapshots,
  loadB197ProgressSnapshot,
  saveB197ProgressBatch,
  saveB197ProgressSnapshot,
} from '../services/offlineB197Cache';
import type { B197ProgressSummaryDto, StudentTrainingProofDto } from '../types/api';

function createMemoryStorage(): Storage {
  const store = new Map<string, string>();
  return {
    get length() {
      return store.size;
    },
    clear() {
      store.clear();
    },
    getItem(key: string) {
      return store.has(key) ? store.get(key)! : null;
    },
    key(index: number) {
      return Array.from(store.keys())[index] ?? null;
    },
    removeItem(key: string) {
      store.delete(key);
    },
    setItem(key: string, value: string) {
      store.set(key, value);
    },
  };
}

describe('B197 progress tracker domain & certificate export (LH-M01)', () => {
  it('computes manual minutes, units, Testfahrt & Anlage-7 status accurately', () => {
    const progress = computeStudentB197Progress({
      licenseClass: 'B197',
      b197CertificateIssuedAt: null,
      b197CertificateNumber: null,
      rides: [
        {
          id: 'r1',
          date: '2026-12-01',
          startTime: '09:00',
          durationMin: 90,
          category: 'regular',
          status: 'completed',
          transmission: 'manual',
          signatureStatus: 'signed_in_car',
        },
        {
          id: 'r2',
          date: '2026-12-03',
          startTime: '10:00',
          durationMin: 270,
          category: 'overland',
          status: 'completed',
          transmission: 'manual',
          signatureStatus: 'signed_in_car',
        },
        {
          id: 'r3',
          date: '2026-12-05',
          startTime: '14:00',
          durationMin: 90,
          category: 'regular',
          status: 'completed',
          transmission: 'manual',
          signatureStatus: 'signed_in_car',
          isB197TestDrive: true,
          b197TestDriveDurationMin: 20,
          b197TestDriveUrbanRuralConfirmed: true,
          b197TestDrivePassed: true,
          instructorName: 'Max Fahrlehrer',
          vehicleCode: 'M-SW 1',
        },
      ],
    });

    expect(progress.applicable).toBe(true);
    expect(progress.requiredMinutes).toBe(DEFAULT_B197_REQUIRED_MINUTES);
    expect(progress.completedManualMinutes).toBe(450);
    expect(progress.completedManualUnits).toBe(10);
    expect(progress.manualRequirementFulfilled).toBe(true);
    expect(progress.testDriveStatus).toBe('passed');
    expect(progress.testDrivePassedAt).toBe('2026-12-05');
    expect(progress.certificateStatus).toBe('ready_to_print');
    expect(progress.readyForPracticalExam).toBe(true);
  });

  it('rejects premature or incomplete 15-min B197 test drive eligibility', () => {
    expect(
      validateB197TestDriveEligibility({
        priorManualMinutes: 360,
        currentRideManualMinutes: 45,
        testDriveDurationMin: 15,
        urbanRuralConfirmed: true,
        effectiveTransmission: 'manual',
      }).ok,
    ).toBe(false);

    expect(
      validateB197TestDriveEligibility({
        priorManualMinutes: 405,
        currentRideManualMinutes: 45,
        testDriveDurationMin: 15,
        urbanRuralConfirmed: true,
        effectiveTransmission: 'manual',
      }).ok,
    ).toBe(true);
  });

  it('defaults guard config safely when omitted on school', () => {
    expect(resolveB197GuardConfig(null)).toEqual({
      mode: 'warn_only',
      requiredManualMinutes: 450,
    });
  });

  it('renders XSS-safe Anlage 7 FeV certificate HTML with manual units and Testfahrt details', () => {
    const proof: StudentTrainingProofDto = {
      school: {
        id: 'sch-1',
        name: 'Fahrschule <script>alert(1)</script>',
        address: 'Hauptstr. 1, München',
      },
      student: {
        id: 'stu-1',
        fullName: 'Lisa <img src=x onerror=alert(2)>',
        shortCode: 'LM-1',
        licenseClass: 'B197',
        primaryInstructorName: 'Max Fahrlehrer',
        defaultBranchName: 'Zentrale',
      },
      filters: { startDate: null, endDate: null, onlySpecialRides: false },
      generatedAt: '2026-12-10T10:00:00.000Z',
      summary: {
        totalRides: 1,
        totalUnits: 10,
        totalMinutes: 450,
        signedRidesCount: 1,
        unsignedRidesCount: 0,
        categories: {
          regular: { ridesCount: 1, completedUnits: 10, requiredUnits: null, openUnits: null },
          overland: { ridesCount: 0, completedUnits: 0, requiredUnits: 5, openUnits: 5 },
          highway: { ridesCount: 0, completedUnits: 0, requiredUnits: 4, openUnits: 4 },
          night: { ridesCount: 0, completedUnits: 0, requiredUnits: 3, openUnits: 3 },
          specialClass: { ridesCount: 0, completedUnits: 0, requiredUnits: null, openUnits: null },
          practicalExam: { ridesCount: 0, completedUnits: 0, requiredUnits: null, openUnits: null },
        },
      },
      b197ManualProof: {
        applicable: true,
        requiredUnits: 10,
        requiredMinutes: 450,
        completedManualUnits: 10,
        completedManualMinutes: 450,
        signedManualUnits: 10,
        signedManualMinutes: 450,
        openManualUnits: 0,
        missingManualMinutes: 0,
        fulfilled: true,
        testDriveStatus: 'passed',
        testDrivePassedAt: '2026-12-09',
        testDriveRideId: 'r-td',
        testDriveDurationMin: 20,
        testDriveUrbanRuralConfirmed: true,
        testDriveInstructorName: 'Max Fahrlehrer',
        testDriveVehicleCode: 'M-SW 1',
        testDriveSigned: true,
        certificateStatus: 'issued',
        certificateIssuedAt: '2026-12-10T09:00:00.000Z',
        certificateNumber: 'B197-2026-ABCDEF',
        readyForPracticalExam: true,
      },
      rides: [
        {
          id: 'r-td',
          date: '2026-12-09',
          startTime: '09:00',
          endTime: '09:45',
          durationMin: 45,
          unitsCount: 1,
          category: 'regular',
          transmission: 'manual',
          isB197TestDrive: true,
          b197TestDriveDurationMin: 20,
          b197TestDriveUrbanRuralConfirmed: true,
          b197TestDrivePassed: true,
          vehicleCode: 'M-SW 1',
          vehicleLabel: 'VW Golf',
          secondaryVehicleCode: null,
          instructorName: 'Max Fahrlehrer',
          lessonTopic: 'Testfahrt',
          signatureStatus: 'signed_in_car',
          signedAt: '2026-12-09T09:46:00.000Z',
          studentSignatureData: null,
        },
      ],
    };

    const html = buildB197Anlage7CertificateHtml(proof);
    expect(html).toContain('Ausbildungsbescheinigung gemäß Anlage 7 zur FeV');
    expect(html).toContain('B197-2026-ABCDEF');
    expect(html).toContain('450 / 450 Min.');
    expect(html).toContain('09.12.2026');
    expect(html).not.toContain('<script>alert(1)</script>');
    expect(html).not.toContain('<img src=x onerror=alert(2)>');
  });

  it('persists and restores offline B197 progress snapshots via fallback storage', async () => {
    const storage = createMemoryStorage();
    const summary: B197ProgressSummaryDto = {
      applicable: true,
      requiredMinutes: 450,
      requiredUnits: 10,
      completedManualMinutes: 405,
      completedManualUnits: 9,
      signedManualMinutes: 405,
      signedManualUnits: 9,
      missingManualMinutes: 45,
      missingManualUnits: 1,
      manualRequirementFulfilled: false,
      testDriveStatus: 'open',
      testDrivePassedAt: null,
      testDriveRideId: null,
      testDriveDurationMin: null,
      testDriveUrbanRuralConfirmed: false,
      testDriveInstructorName: null,
      testDriveVehicleCode: null,
      testDriveSigned: false,
      certificateStatus: 'not_ready',
      certificateIssuedAt: null,
      certificateNumber: null,
      readyForPracticalExam: false,
    };

    await saveB197ProgressSnapshot('stu-offline-1', summary, storage);
    const loaded = await loadB197ProgressSnapshot('stu-offline-1', storage);
    expect(loaded?.progress.completedManualMinutes).toBe(405);

    await saveB197ProgressBatch(
      [{ studentId: 'stu-offline-2', progress: { ...summary, completedManualMinutes: 450 } }],
      storage,
    );
    const all = await loadAllB197ProgressSnapshots(storage);
    expect(Object.keys(all)).toEqual(['stu-offline-1', 'stu-offline-2']);
  });
});
