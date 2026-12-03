import type { ActiveInstructorTab } from '../types/api';

export type HelpRole = 'instructor' | 'student' | 'admin';

export type HelpCategoryId =
  | 'quickstart'
  | 'calendar'
  | 'ai-planner'
  | 'vehicles-classes'
  | 'students'
  | 'locations-map'
  | 'security-backup'
  | 'admin-portal'
  | 'student-portal';

export interface HelpCategoryMeta {
  id: HelpCategoryId;
  label: string;
  description: string;
  order: number;
}

export type HelpDeepLink =
  | {
      role: 'instructor';
      tab: Exclude<ActiveInstructorTab, 'help'>;
      label: string;
    }
  | {
      role: 'admin';
      tab: 'ai' | 'prompts' | 'diagnostics' | 'smtp' | 'users' | 'backups' | 'stats' | 'legal';
      label: string;
    }
  | {
      role: 'student';
      tab: 'lessons' | 'availability' | 'profile';
      label: string;
    };

export interface ManualEntry {
  id: string;
  title: string;
  roles: HelpRole[];
  category: HelpCategoryId;
  keywords: string[];
  summary: string;
  steps: string[];
  tip?: string;
  deepLink?: HelpDeepLink;
}

/**
 * Joins an entry's summary, numbered steps, and optional tip into a single
 * searchable plain-text body string.
 */
export function getEntryBodyText(entry: ManualEntry): string {
  const parts: string[] = [entry.summary.trim()];
  entry.steps.forEach((step, idx) => {
    parts.push(`${idx + 1}. ${step.trim()}`);
  });
  if (entry.tip && entry.tip.trim().length > 0) {
    parts.push(`Tipp: ${entry.tip.trim()}`);
  }
  return parts.join(' ');
}
