export interface PromptDiffLine {
  type: 'equal' | 'add' | 'remove';
  oldLineNumber: number | null;
  newLineNumber: number | null;
  text: string;
}

export interface PromptDiffStats {
  added: number;
  removed: number;
  unchanged: number;
  hasChanges: boolean;
}

export interface PromptDiffResult {
  lines: PromptDiffLine[];
  stats: PromptDiffStats;
}

export type CompactDiffBlock =
  | { kind: 'line'; line: PromptDiffLine }
  | { kind: 'collapsed'; hiddenCount: number; startOldLine: number; startNewLine: number };

export interface SideBySideDiffRow {
  left: PromptDiffLine | null;
  right: PromptDiffLine | null;
}

function normalizeText(text: string): string {
  return text.replace(/\r\n/g, '\n').trim();
}

/**
 * Computes an exact line-by-line LCS diff between two system prompt strings.
 */
export function computeLineDiff(beforeText: string, afterText: string): PromptDiffResult {
  const beforeNorm = normalizeText(beforeText);
  const afterNorm = normalizeText(afterText);

  if (!beforeNorm && !afterNorm) {
    return {
      lines: [],
      stats: { added: 0, removed: 0, unchanged: 0, hasChanges: false },
    };
  }

  const a = beforeNorm ? beforeNorm.split('\n') : [];
  const b = afterNorm ? afterNorm.split('\n') : [];
  const m = a.length;
  const n = b.length;

  const dp: Uint16Array[] = Array.from({ length: m + 1 }, () => new Uint16Array(n + 1));
  for (let i = m - 1; i >= 0; i -= 1) {
    const row = dp[i];
    const nextRow = dp[i + 1];
    for (let j = n - 1; j >= 0; j -= 1) {
      if (a[i] === b[j]) {
        row[j] = 1 + nextRow[j + 1];
      } else {
        row[j] = nextRow[j] >= row[j + 1] ? nextRow[j] : row[j + 1];
      }
    }
  }

  const lines: PromptDiffLine[] = [];
  let i = 0;
  let j = 0;
  let added = 0;
  let removed = 0;
  let unchanged = 0;

  while (i < m && j < n) {
    if (a[i] === b[j]) {
      lines.push({
        type: 'equal',
        oldLineNumber: i + 1,
        newLineNumber: j + 1,
        text: a[i],
      });
      unchanged += 1;
      i += 1;
      j += 1;
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      lines.push({
        type: 'remove',
        oldLineNumber: i + 1,
        newLineNumber: null,
        text: a[i],
      });
      removed += 1;
      i += 1;
    } else {
      lines.push({
        type: 'add',
        oldLineNumber: null,
        newLineNumber: j + 1,
        text: b[j],
      });
      added += 1;
      j += 1;
    }
  }

  while (i < m) {
    lines.push({
      type: 'remove',
      oldLineNumber: i + 1,
      newLineNumber: null,
      text: a[i],
    });
    removed += 1;
    i += 1;
  }

  while (j < n) {
    lines.push({
      type: 'add',
      oldLineNumber: null,
      newLineNumber: j + 1,
      text: b[j],
    });
    added += 1;
    j += 1;
  }

  return {
    lines,
    stats: {
      added,
      removed,
      unchanged,
      hasChanges: added > 0 || removed > 0,
    },
  };
}

/**
 * Collapses long stretches of unchanged lines while retaining `contextLines` around each edit.
 */
export function buildCompactDiffBlocks(
  lines: PromptDiffLine[],
  contextLines = 3,
): CompactDiffBlock[] {
  if (lines.length === 0) return [];

  const changedIndices: number[] = [];
  lines.forEach((line, idx) => {
    if (line.type !== 'equal') changedIndices.push(idx);
  });

  if (changedIndices.length === 0) {
    return [
      {
        kind: 'collapsed',
        hiddenCount: lines.length,
        startOldLine: lines[0]?.oldLineNumber ?? 1,
        startNewLine: lines[0]?.newLineNumber ?? 1,
      },
    ];
  }

  const visible = new Uint8Array(lines.length);
  for (const idx of changedIndices) {
    const start = Math.max(0, idx - contextLines);
    const end = Math.min(lines.length - 1, idx + contextLines);
    for (let k = start; k <= end; k += 1) {
      visible[k] = 1;
    }
  }

  const blocks: CompactDiffBlock[] = [];
  let cursor = 0;
  while (cursor < lines.length) {
    if (visible[cursor]) {
      blocks.push({ kind: 'line', line: lines[cursor] });
      cursor += 1;
      continue;
    }
    const collapsedStart = cursor;
    while (cursor < lines.length && !visible[cursor]) {
      cursor += 1;
    }
    const hiddenCount = cursor - collapsedStart;
    if (hiddenCount <= 2) {
      for (let k = collapsedStart; k < cursor; k += 1) {
        blocks.push({ kind: 'line', line: lines[k] });
      }
    } else {
      blocks.push({
        kind: 'collapsed',
        hiddenCount,
        startOldLine: lines[collapsedStart]?.oldLineNumber ?? collapsedStart + 1,
        startNewLine: lines[collapsedStart]?.newLineNumber ?? collapsedStart + 1,
      });
    }
  }

  return blocks;
}

/**
 * Pairs removed and added runs side-by-side for Vorher/Nachher comparison.
 */
export function buildSideBySideRows(lines: PromptDiffLine[]): SideBySideDiffRow[] {
  const rows: SideBySideDiffRow[] = [];
  let i = 0;
  while (i < lines.length) {
    const cur = lines[i];
    if (cur.type === 'equal') {
      rows.push({ left: cur, right: cur });
      i += 1;
      continue;
    }

    const removes: PromptDiffLine[] = [];
    const adds: PromptDiffLine[] = [];
    while (i < lines.length && lines[i].type === 'remove') {
      removes.push(lines[i]);
      i += 1;
    }
    while (i < lines.length && lines[i].type === 'add') {
      adds.push(lines[i]);
      i += 1;
    }

    const maxLen = Math.max(removes.length, adds.length);
    for (let k = 0; k < maxLen; k += 1) {
      rows.push({
        left: removes[k] ?? null,
        right: adds[k] ?? null,
      });
    }
  }
  return rows;
}

/**
 * Extracts unique `{{...}}` placeholders in order of appearance.
 */
export function extractPlaceholdersFromPrompt(text: string): string[] {
  const found = new Set<string>();
  const re = /\{\{([a-zA-Z0-9_]+)\}\}/g;
  let match: RegExpExecArray | null;
  while ((match = re.exec(text)) !== null) {
    found.add(`{{${match[1]}}}`);
  }
  return Array.from(found);
}
