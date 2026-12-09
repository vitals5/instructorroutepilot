/**
 * Helpers for summarizing and syncing the unified two-stage (24h & 2h)
 * appointment reminder settings across instructor settings, onboarding, and API.
 */

export interface ReminderSummaryParams {
  remindersMasterEnabled?: boolean | null;
  reminder24hDefaultEnabled?: boolean | null;
  reminder2hDefaultEnabled?: boolean | null;
}

/**
 * Formats a concise human-readable label for the settings summary strip
 * reflecting the instructor master switch and active school reminder stages.
 */
export function formatReminderSummaryLabel(params: ReminderSummaryParams): string {
  if (params.remindersMasterEnabled === false) {
    return 'Deaktiviert';
  }
  const rem24 = params.reminder24hDefaultEnabled ?? true;
  const rem2 = params.reminder2hDefaultEnabled ?? false;
  if (rem24 && rem2) {
    return 'Aktiv (24 Std. & 2 Std.)';
  }
  if (rem24) {
    return 'Aktiv (24 Std. vorher)';
  }
  if (rem2) {
    return 'Aktiv (2 Std. vorher)';
  }
  return 'Aktiv (Schüler-Wahl)';
}

/**
 * Keeps the legacy `reminder_offset_hours` DB column aligned for older readers
 * or fallback paths based on the active 24h / 2h reminder stage defaults.
 */
export function deriveLegacyReminderOffsetHours(
  reminder24hEnabled: boolean,
  reminder2hEnabled: boolean,
): number {
  if (reminder24hEnabled) return 24;
  if (reminder2hEnabled) return 2;
  return 24;
}
