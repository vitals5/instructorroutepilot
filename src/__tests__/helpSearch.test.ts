import { describe, expect, it } from 'vitest';
import {
  extractContextSnippet,
  getHighlightSegments,
  normalizeGerman,
  searchManualEntries,
} from '../help/helpSearch';
import { HELP_CATEGORY_MAP, MANUAL_ENTRIES } from '../help/manualEntries';
import type { ManualEntry } from '../help/manualTypes';

describe('Static manual data integrity', () => {
  it('provides at least 30 well-formed entries with unique IDs and valid metadata', () => {
    expect(MANUAL_ENTRIES.length).toBeGreaterThanOrEqual(30);

    const seenIds = new Set<string>();
    const validInstructorTabs = new Set([
      'calendar',
      'planner',
      'billing',
      'reports',
      'students',
      'branches',
      'rules',
      'team',
      'settings',
    ]);
    const validAdminTabs = new Set([
      'ai',
      'prompts',
      'diagnostics',
      'smtp',
      'users',
      'backups',
      'stats',
      'legal',
    ]);
    const validStudentTabs = new Set(['lessons', 'availability', 'profile']);

    for (const entry of MANUAL_ENTRIES) {
      expect(seenIds.has(entry.id)).toBe(false);
      seenIds.add(entry.id);

      expect(entry.title.trim().length).toBeGreaterThan(5);
      expect(entry.summary.trim().length).toBeGreaterThan(10);
      expect(entry.steps.length).toBeGreaterThan(0);
      expect(entry.keywords.length).toBeGreaterThan(0);
      expect(entry.roles.length).toBeGreaterThan(0);
      expect(HELP_CATEGORY_MAP[entry.category]).toBeDefined();

      if (entry.deepLink) {
        expect(entry.deepLink.label.trim().length).toBeGreaterThan(0);
        if (entry.deepLink.role === 'instructor') {
          expect(validInstructorTabs.has(entry.deepLink.tab)).toBe(true);
        } else if (entry.deepLink.role === 'admin') {
          expect(validAdminTabs.has(entry.deepLink.tab)).toBe(true);
        } else {
          expect(validStudentTabs.has(entry.deepLink.tab)).toBe(true);
        }
      }
    }
  });
});

describe('German normalization, weighted ranking, fuzzy tolerance & highlighting', () => {
  it('folds German umlauts, eszett, and whitespace cleanly', () => {
    expect(normalizeGerman('Führerschein   Straße  Überland  Größe')).toBe(
      'fuehrerschein strasse ueberland groesse',
    );
  });

  it('weights title and keyword hits strictly higher than body-only hits', () => {
    const synthetic: ManualEntry[] = [
      {
        id: 'body-only',
        title: 'Allgemeine Terminregeln',
        roles: ['instructor'],
        category: 'calendar',
        keywords: ['Kalender'],
        summary: 'Hinweise zur täglichen Zeitplanung.',
        steps: ['Bei Sonderfällen wie Wechselregel beachten, was im Alltag gilt.'],
      },
      {
        id: 'keyword-hit',
        title: 'Regelübersicht',
        roles: ['instructor'],
        category: 'vehicles-classes',
        keywords: ['Wechselregel'],
        summary: 'Übersicht über Regeln.',
        steps: ['Regel prüfen.'],
      },
      {
        id: 'title-hit',
        title: 'Wechselregel im Detail',
        roles: ['instructor'],
        category: 'vehicles-classes',
        keywords: ['Getriebe'],
        summary: 'Erklärung der Regel.',
        steps: ['Einstellung öffnen.'],
      },
    ];

    const hits = searchManualEntries(synthetic, { query: 'Wechselregel' });
    expect(hits.map((h) => h.entry.id)).toEqual([
      'title-hit',
      'keyword-hit',
      'body-only',
    ]);
    expect(hits[0].score).toBeGreaterThan(hits[1].score);
    expect(hits[1].score).toBeGreaterThan(hits[2].score);
  });

  it('prioritizes B197 switch entry for "B197" and "B 197" spacing variants', () => {
    const directHits = searchManualEntries(MANUAL_ENTRIES, { query: 'B197' });
    const spacedHits = searchManualEntries(MANUAL_ENTRIES, { query: 'B 197' });

    expect(directHits.length).toBeGreaterThan(0);
    expect(directHits[0].entry.id).toBe('b197-switch-rule');
    expect(spacedHits.length).toBeGreaterThan(0);
    expect(spacedHits[0].entry.id).toBe('b197-switch-rule');
  });

  it('finds license plate examples with spaces or hyphens ("RMB 828", "RMB-828", "RMB828")', () => {
    for (const variant of ['RMB 828', 'RMB-828', 'RMB828']) {
      const hits = searchManualEntries(MANUAL_ENTRIES, { query: variant });
      expect(hits.some((h) => h.entry.id === 'vehicle-pool-setup')).toBe(true);
    }
  });

  it('finds entries via umlaut-folded queries ("Fuehrerschein", "Ueberland", "Strasse")', () => {
    const fuehrerHits = searchManualEntries(MANUAL_ENTRIES, {
      query: 'Fuehrerschein',
    });
    expect(fuehrerHits.length).toBeGreaterThan(0);

    const ueberlandHits = searchManualEntries(MANUAL_ENTRIES, {
      query: 'Ueberland',
    });
    expect(ueberlandHits.some((h) => h.entry.id === 'ai-special-rides')).toBe(true);

    const strasseHits = searchManualEntries(MANUAL_ENTRIES, {
      query: 'Strassenrouting',
    });
    expect(
      strasseHits.some((h) => h.entry.id === 'route-map-simulation-osrm'),
    ).toBe(true);
  });

  it('tolerates minor typos via Damerau-Levenshtein ("Autobhan", "Nachtfarht")', () => {
    const highwayHits = searchManualEntries(MANUAL_ENTRIES, { query: 'Autobhan' });
    expect(highwayHits.some((h) => h.entry.id === 'ai-special-rides')).toBe(true);

    const nightHits = searchManualEntries(MANUAL_ENTRIES, { query: 'Nachtfarht' });
    expect(nightHits.some((h) => h.entry.id === 'ai-night-darkness')).toBe(true);
  });

  it('respects role and category filters cleanly', () => {
    const studentBackup = searchManualEntries(MANUAL_ENTRIES, {
      query: 'Backup',
      roleFilter: 'student',
    });
    expect(studentBackup.some((h) => h.entry.id === 'backup-restore')).toBe(false);

    const adminBackup = searchManualEntries(MANUAL_ENTRIES, {
      query: 'Backup',
      roleFilter: 'admin',
    });
    expect(adminBackup[0]?.entry.id).toBe('backup-restore');

    const plannerOnly = searchManualEntries(MANUAL_ENTRIES, {
      query: '',
      categoryFilter: 'ai-planner',
    });
    expect(plannerOnly.length).toBeGreaterThan(0);
    expect(plannerOnly.every((h) => h.entry.category === 'ai-planner')).toBe(true);
  });

  it('highlights original text across umlauts and spacing variants without HTML injection', () => {
    const segUmlaut = getHighlightSegments(
      'Führerscheinklasse wählen',
      'Fuehrerschein',
    );
    expect(
      segUmlaut.filter((s) => s.highlight).map((s) => s.text),
    ).toEqual(['Führerschein']);

    const segCompact = getHighlightSegments(
      'Wechsel bei B197 ab dem 5. Termin',
      'B 197',
    );
    expect(
      segCompact.filter((s) => s.highlight).map((s) => s.text),
    ).toEqual(['B197']);

    const segPlate = getHighlightSegments(
      'Beispielkennzeichen RMB 828 im Pool',
      'RMB828',
    );
    expect(
      segPlate.filter((s) => s.highlight).map((s) => s.text),
    ).toEqual(['RMB 828']);
  });

  it('extracts a bounded context snippet centered on body matches', () => {
    const entry: ManualEntry = {
      id: 'long-body',
      title: 'Testthema',
      roles: ['instructor'],
      category: 'quickstart',
      keywords: ['Test'],
      summary:
        'Eine längere Einleitung erklärt zunächst allgemeine Abläufe im Alltag einer modernen Fahrschule bevor spezielle Begriffe folgen.',
      steps: [
        'Erster regulärer Arbeitsschritt zur Vorbereitung aller Stammdaten.',
        'Im dritten Abschnitt taucht der gesuchte Spezialbegriff Dämmerungsfenster direkt neben dem Zeitplan auf und wird hervorgehoben.',
      ],
    };

    const snippet = extractContextSnippet(entry, 'Dämmerungsfenster', 110);
    expect(snippet.toLowerCase()).toContain('dämmerungsfenster');
    expect(snippet.length).toBeLessThanOrEqual(120);
  });
});
