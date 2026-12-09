import { describe, expect, it } from 'vitest';
import {
  deriveLegacyReminderOffsetHours,
  formatReminderSummaryLabel,
} from '../domain/reminderSummary';
import { searchManualEntries } from '../help/helpSearch';
import { MANUAL_ENTRIES } from '../help/manualEntries';

describe('Unified reminder settings helpers & merged help entry', () => {
  it('formats summary labels cleanly across master switch and 24h/2h combinations', () => {
    expect(
      formatReminderSummaryLabel({
        remindersMasterEnabled: false,
        reminder24hDefaultEnabled: true,
        reminder2hDefaultEnabled: true,
      }),
    ).toBe('Deaktiviert');

    expect(
      formatReminderSummaryLabel({
        remindersMasterEnabled: true,
        reminder24hDefaultEnabled: true,
        reminder2hDefaultEnabled: true,
      }),
    ).toBe('Aktiv (24 Std. & 2 Std.)');

    expect(
      formatReminderSummaryLabel({
        remindersMasterEnabled: true,
        reminder24hDefaultEnabled: true,
        reminder2hDefaultEnabled: false,
      }),
    ).toBe('Aktiv (24 Std. vorher)');

    expect(
      formatReminderSummaryLabel({
        remindersMasterEnabled: true,
        reminder24hDefaultEnabled: false,
        reminder2hDefaultEnabled: true,
      }),
    ).toBe('Aktiv (2 Std. vorher)');

    expect(
      formatReminderSummaryLabel({
        remindersMasterEnabled: true,
        reminder24hDefaultEnabled: false,
        reminder2hDefaultEnabled: false,
      }),
    ).toBe('Aktiv (Schüler-Wahl)');
  });

  it('derives compatible legacy offset hours from active 24h/2h defaults', () => {
    expect(deriveLegacyReminderOffsetHours(true, false)).toBe(24);
    expect(deriveLegacyReminderOffsetHours(true, true)).toBe(24);
    expect(deriveLegacyReminderOffsetHours(false, true)).toBe(2);
    expect(deriveLegacyReminderOffsetHours(false, false)).toBe(24);
  });

  it('merges overlapping manual entries into ride-reminders-and-cancellations without duplicate card', () => {
    expect(MANUAL_ENTRIES.find((e) => e.id === 'ride-reminders-24h-2h')).toBeUndefined();
    const merged = MANUAL_ENTRIES.find((e) => e.id === 'ride-reminders-and-cancellations');
    expect(merged).toBeDefined();
    expect(merged?.title).toContain('24 Std.');
    expect(merged?.title).toContain('2 Std.');

    for (const q of ['24h', '2h', 'Terminerinnerung', 'Web-Push', 'Absage']) {
      const hits = searchManualEntries(MANUAL_ENTRIES, { query: q });
      expect(hits.some((h) => h.entry.id === 'ride-reminders-and-cancellations')).toBe(true);
    }
  });
});
