import { describe, expect, it } from 'vitest';
import {
  buildCompactDiffBlocks,
  buildSideBySideRows,
  computeLineDiff,
  extractPlaceholdersFromPrompt,
} from '../domain/promptDiff';

describe('Prompt Diff Engine & Placeholder Extraction', () => {
  it('detects unchanged text cleanly with zero added/removed lines', () => {
    const text = 'Zeile 1\nZeile 2\nZeile 3';
    const diff = computeLineDiff(text, '  Zeile 1\r\nZeile 2\r\nZeile 3  ');
    expect(diff.stats).toEqual({
      added: 0,
      removed: 0,
      unchanged: 3,
      hasChanges: false,
    });
    expect(buildCompactDiffBlocks(diff.lines)).toEqual([
      { kind: 'collapsed', hiddenCount: 3, startOldLine: 1, startNewLine: 1 },
    ]);
  });

  it('computes line-level additions, removals, line numbers, compact blocks and side-by-side rows', () => {
    const before = [
      'A',
      'B',
      'C',
      'D',
      'E',
      'Alt-Regel: normal gewichten',
      'G',
      'H',
      'I',
      'J',
      'K',
    ].join('\n');
    const after = [
      'A',
      'B',
      'C',
      'D',
      'E',
      'Neu-Regel: Fahrzeugwechsel streng minimieren',
      'Zusatz-Priorität',
      'G',
      'H',
      'I',
      'J',
      'K',
    ].join('\n');

    const diff = computeLineDiff(before, after);
    expect(diff.stats.hasChanges).toBe(true);
    expect(diff.stats.removed).toBe(1);
    expect(diff.stats.added).toBe(2);
    expect(diff.stats.unchanged).toBe(10);

    const blocks = buildCompactDiffBlocks(diff.lines, 1);
    expect(blocks.some((b) => b.kind === 'collapsed')).toBe(true);
    expect(blocks.some((b) => b.kind === 'line' && b.line.type === 'remove')).toBe(true);
    expect(blocks.some((b) => b.kind === 'line' && b.line.type === 'add')).toBe(true);

    const sideRows = buildSideBySideRows(diff.lines);
    const modifiedRows = sideRows.filter(
      (r) => r.left?.type === 'remove' || r.right?.type === 'add',
    );
    expect(modifiedRows).toHaveLength(2);
    expect(modifiedRows[0].left?.text).toBe('Alt-Regel: normal gewichten');
    expect(modifiedRows[0].right?.text).toBe('Neu-Regel: Fahrzeugwechsel streng minimieren');
    expect(modifiedRows[1].left).toBeNull();
    expect(modifiedRows[1].right?.text).toBe('Zusatz-Priorität');
  });

  it('extracts unique {{...}} placeholders in order of appearance', () => {
    const prompt =
      'Puffer {{buffer_minutes}}, Block {{max_block_units}}, nochmals {{buffer_minutes}} und {{first_vehicle_id}}.';
    expect(extractPlaceholdersFromPrompt(prompt)).toEqual([
      '{{buffer_minutes}}',
      '{{max_block_units}}',
      '{{first_vehicle_id}}',
    ]);
  });
});
