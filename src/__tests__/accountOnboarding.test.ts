import { describe, expect, it } from 'vitest';
import {
  evaluateAdminSetupChecklist,
  evaluateStaffSetupChecklist,
  getOnboardingStepsForRole,
  resolveOnboardingRoleKind,
} from '../domain/accountOnboarding';
import type { BranchDto, StudentDto, VehicleDto } from '../types/api';

describe('v2.16.0 multi-role account onboarding helpers', () => {
  it('resolves all user roles into the right onboarding flow', () => {
    expect(resolveOnboardingRoleKind('school_admin')).toBe('school_admin');
    expect(resolveOnboardingRoleKind('instructor')).toBe('instructor');
    expect(resolveOnboardingRoleKind('dispatcher')).toBe('dispatcher');
    expect(resolveOnboardingRoleKind('admin')).toBe('admin');
    expect(resolveOnboardingRoleKind('platform_admin')).toBe('admin');
    expect(resolveOnboardingRoleKind('student')).toBe('student');
    expect(resolveOnboardingRoleKind(undefined)).toBe('instructor');
  });

  it('returns sequential role-tailored steps for every role', () => {
    const expectations: Array<{ role: 'school_admin' | 'instructor' | 'dispatcher' | 'admin' | 'student'; count: number }> = [
      { role: 'school_admin', count: 5 },
      { role: 'instructor', count: 4 },
      { role: 'dispatcher', count: 3 },
      { role: 'admin', count: 4 },
      { role: 'student', count: 3 },
    ];
    for (const exp of expectations) {
      const steps = getOnboardingStepsForRole(exp.role);
      expect(steps).toHaveLength(exp.count);
      expect(steps.map((s) => s.step)).toEqual(
        Array.from({ length: exp.count }, (_, idx) => idx + 1),
      );
      expect(
        steps.every((s) => s.title.trim().length > 3 && s.description.trim().length > 10),
      ).toBe(true);
    }
  });

  it('evaluates staff and admin setup checklists accurately', () => {
    const branches: BranchDto[] = [
      {
        id: 'b1',
        instructorId: 'i1',
        name: 'Hauptfiliale',
        street: 'Ringstr. 1',
        postalCode: '94315',
        city: 'Straubing',
        lat: 48.88,
        lng: 12.57,
        color: '#0f766e',
        isDefaultStart: true,
        isDefaultEnd: true,
        isActive: true,
      },
    ];
    const vehicles: VehicleDto[] = [
      {
        id: 'v1',
        instructorId: 'i1',
        code: 'SR-RP 1',
        label: 'VW Golf',
        vehicleType: 'car_manual',
        transmission: 'manual',
        compatibleClasses: ['B'],
        homeLocation: 'Hauptfiliale',
        homeBranchId: 'b1',
        usedPrivately: false,
        isDefaultForTransmission: true,
        isActive: true,
        color: '#0f766e',
      },
    ];
    const students: StudentDto[] = [];

    const staffSummary = evaluateStaffSetupChecklist({
      role: 'school_admin',
      branches,
      vehicles,
      students,
      activeDaysCount: 5,
      calendarFeedEnabled: false,
    });
    expect(staffSummary.totalCount).toBe(5);
    expect(staffSummary.completedCount).toBe(3);

    const adminSummary = evaluateAdminSetupChecklist({
      hasOpenRouterKey: true,
      openrouterModel: 'openai/gpt-4o-mini',
      smtpConfigured: true,
      operatorName: 'Max Muster',
      operatorEmail: 'info@example.de',
      backupEnabled: false,
    });
    expect(adminSummary.totalCount).toBe(4);
    expect(adminSummary.completedCount).toBe(3);
  });
});
