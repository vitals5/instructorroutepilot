import type { UserRole } from '../types/api';

export function isPlatformAdminRole(role?: string | null): boolean {
  return role === 'admin' || role === 'platform_admin';
}

export function isSchoolAdminRole(role?: string | null): boolean {
  return role === 'school_admin';
}

export function isDispatcherRole(role?: string | null): boolean {
  return role === 'dispatcher';
}

export function isInstructorCapableRole(role?: string | null): boolean {
  return role === 'school_admin' || role === 'instructor';
}

export function isSchoolStaffRole(role?: string | null): boolean {
  return role === 'school_admin' || role === 'instructor' || role === 'dispatcher';
}

export function getRoleLabelDe(role?: UserRole | string | null): string {
  switch (role) {
    case 'platform_admin':
    case 'admin':
      return 'Plattform-Admin';
    case 'school_admin':
      return 'Fahrschulleitung';
    case 'instructor':
      return 'Fahrlehrer';
    case 'dispatcher':
      return 'Zuteiler / Büro';
    case 'student':
      return 'Fahrschüler';
    default:
      return 'Benutzer';
  }
}

export function getRoleBadgeClass(role?: UserRole | string | null): string {
  switch (role) {
    case 'platform_admin':
    case 'admin':
      return 'bg-slate-900 text-white border border-slate-900';
    case 'school_admin':
      return 'bg-indigo-50 text-indigo-800 border border-indigo-200';
    case 'instructor':
      return 'bg-teal-50 text-teal-800 border border-teal-200';
    case 'dispatcher':
      return 'bg-amber-50 text-amber-800 border border-amber-200';
    case 'student':
      return 'bg-sky-50 text-sky-800 border border-sky-200';
    default:
      return 'bg-slate-100 text-slate-700 border border-slate-200';
  }
}
