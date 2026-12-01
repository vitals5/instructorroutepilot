import type { UserRole } from '../types.js';

export const ALL_USER_ROLES: readonly UserRole[] = [
  'admin',
  'platform_admin',
  'school_admin',
  'instructor',
  'dispatcher',
  'student',
] as const;

export const PLATFORM_ADMIN_ROLES: readonly UserRole[] = ['admin', 'platform_admin'] as const;
export const INSTRUCTOR_CAPABLE_ROLES: readonly UserRole[] = [
  'school_admin',
  'instructor',
] as const;
export const SCHOOL_STAFF_ROLES: readonly UserRole[] = [
  'school_admin',
  'instructor',
  'dispatcher',
] as const;

export function isPlatformAdminRole(role: string | null | undefined): boolean {
  return role === 'admin' || role === 'platform_admin';
}

export function isSchoolAdminRole(role: string | null | undefined): boolean {
  return role === 'school_admin';
}

export function isDispatcherRole(role: string | null | undefined): boolean {
  return role === 'dispatcher';
}

export function isInstructorCapableRole(role: string | null | undefined): boolean {
  return role === 'school_admin' || role === 'instructor';
}

export function isSchoolStaffRole(role: string | null | undefined): boolean {
  return role === 'school_admin' || role === 'instructor' || role === 'dispatcher';
}

export function isStudentRole(role: string | null | undefined): boolean {
  return role === 'student';
}

export function roleMatchesRequiredList(
  userRole: UserRole | string | null | undefined,
  allowedRoles: readonly UserRole[],
): boolean {
  if (!userRole) return false;
  if (allowedRoles.includes(userRole as UserRole)) return true;
  if (
    isPlatformAdminRole(userRole) &&
    allowedRoles.some((r) => isPlatformAdminRole(r))
  ) {
    return true;
  }
  return false;
}

export function getRoleLabelDe(role: string | null | undefined): string {
  switch (role) {
    case 'admin':
    case 'platform_admin':
      return 'Plattform-Admin';
    case 'school_admin':
      return 'Fahrschulleitung';
    case 'instructor':
      return 'Fahrlehrer';
    case 'dispatcher':
      return 'Zuteiler / Bürokraft';
    case 'student':
      return 'Fahrschüler';
    default:
      return String(role ?? 'Unbekannt');
  }
}
