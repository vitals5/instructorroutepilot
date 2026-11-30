import { HELP_CATEGORY_MAP } from './manualEntries';
import {
  getEntryBodyText,
  type HelpCategoryId,
  type HelpRole,
  type ManualEntry,
} from './manualTypes';

export interface HelpSearchOptions {
  query: string;
  roleFilter?: HelpRole | 'all';
  categoryFilter?: HelpCategoryId | 'all';
}

export interface HelpSearchMatch {
  entry: ManualEntry;
  score: number;
  matchedIn: Array<'title' | 'keywords' | 'category' | 'body'>;
  snippet: string;
  matchedKeywords: string[];
}

export interface HighlightSegment {
  text: string;
  highlight: boolean;
}

interface FoldedIndexMap {
  folded: string;
  origStart: number[];
  origEnd: number[];
}

interface FoldedTokenSpan {
  token: string;
  foldedStart: number;
  foldedEnd: number;
  origStart: number;
  origEnd: number;
}

const UMLAUT_FOLD: Record<string, string> = {
  ä: 'ae',
  ö: 'oe',
  ü: 'ue',
  ß: 'ss',
  ẞ: 'ss',
};

/**
 * Normalizes German text for case-insensitive matching with umlaut/eszett folding
 * (`ä->ae`, `ö->oe`, `ü->ue`, `ß->ss`) and collapsed whitespace.
 */
export function normalizeGerman(input: string): string {
  let out = '';
  let prevSpace = false;
  for (let i = 0; i < input.length; i += 1) {
    const lower = input[i].toLowerCase();
    const mapped = UMLAUT_FOLD[lower] ?? lower;
    if (/\s/.test(mapped)) {
      if (out.length > 0 && !prevSpace) {
        out += ' ';
        prevSpace = true;
      }
    } else {
      out += mapped;
      prevSpace = false;
    }
  }
  return prevSpace ? out.slice(0, -1) : out;
}

/**
 * Strips all non-alphanumeric characters after German normalization so variants
 * such as "B 197" and "B197" or "RMB-828" and "RMB 828" match identically.
 */
export function compactAlphaNum(input: string): string {
  return normalizeGerman(input).replace(/[^a-z0-9]/g, '');
}

function buildFoldedIndexMap(original: string): FoldedIndexMap {
  let folded = '';
  const origStart: number[] = [];
  const origEnd: number[] = [];

  for (let i = 0; i < original.length; i += 1) {
    const ch = original[i];
    const lower = ch.toLowerCase();
    const mapped = UMLAUT_FOLD[lower] ?? lower;
    for (let j = 0; j < mapped.length; j += 1) {
      folded += mapped[j];
      origStart.push(i);
      origEnd.push(i + 1);
    }
  }

  return { folded, origStart, origEnd };
}

function extractFoldedWordSpans(map: FoldedIndexMap): FoldedTokenSpan[] {
  const spans: FoldedTokenSpan[] = [];
  const { folded, origStart, origEnd } = map;
  let i = 0;
  while (i < folded.length) {
    if (!/[a-z0-9]/.test(folded[i])) {
      i += 1;
      continue;
    }
    const start = i;
    while (i < folded.length && /[a-z0-9]/.test(folded[i])) {
      i += 1;
    }
    spans.push({
      token: folded.slice(start, i),
      foldedStart: start,
      foldedEnd: i,
      origStart: origStart[start],
      origEnd: origEnd[i - 1],
    });
  }
  return spans;
}

/**
 * Computes optimal string alignment (restricted Damerau-Levenshtein) distance
 * with an early exit once every row value exceeds `maxDist`.
 */
export function damerauLevenshtein(
  a: string,
  b: string,
  maxDist = 2,
): number {
  const m = a.length;
  const n = b.length;
  if (Math.abs(m - n) > maxDist) return maxDist + 1;
  if (a === b) return 0;
  if (m === 0) return n <= maxDist ? n : maxDist + 1;
  if (n === 0) return m <= maxDist ? m : maxDist + 1;

  const dp: number[][] = Array.from({ length: m + 1 }, () =>
    new Array<number>(n + 1).fill(0),
  );
  for (let i = 0; i <= m; i += 1) dp[i][0] = i;
  for (let j = 0; j <= n; j += 1) dp[0][j] = j;

  for (let i = 1; i <= m; i += 1) {
    let rowMin = maxDist + 1;
    for (let j = 1; j <= n; j += 1) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let val = Math.min(
        dp[i - 1][j] + 1,
        dp[i][j - 1] + 1,
        dp[i - 1][j - 1] + cost,
      );
      if (
        i > 1 &&
        j > 1 &&
        a[i - 1] === b[j - 2] &&
        a[i - 2] === b[j - 1]
      ) {
        val = Math.min(val, dp[i - 2][j - 2] + 1);
      }
      dp[i][j] = val;
      if (val < rowMin) rowMin = val;
    }
    if (rowMin > maxDist) return maxDist + 1;
  }

  return dp[m][n];
}

function getAllowedFuzzyDistance(tokenLen: number): number {
  if (tokenLen >= 8) return 2;
  if (tokenLen >= 4) return 1;
  return 0;
}

function splitQueryTokens(query: string): string[] {
  return normalizeGerman(query)
    .split(/[^a-z0-9]+/)
    .filter((t) => t.length > 0);
}

function extractNormalizedWords(text: string): string[] {
  return normalizeGerman(text)
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length > 0);
}

interface TokenMatchQuality {
  matched: boolean;
  kind: 'exact_word' | 'prefix' | 'substring' | 'fuzzy' | 'none';
}

function evaluateTokenInField(
  token: string,
  normField: string,
  fieldWords: string[],
  compactField: string,
): TokenMatchQuality {
  if (token.length === 0) return { matched: false, kind: 'none' };

  if (fieldWords.includes(token)) {
    return { matched: true, kind: 'exact_word' };
  }

  if (token.length === 1) {
    return { matched: false, kind: 'none' };
  }

  if (fieldWords.some((w) => w.startsWith(token))) {
    return { matched: true, kind: 'prefix' };
  }

  if (token.length >= 3) {
    if (normField.includes(token) || compactField.includes(token)) {
      return { matched: true, kind: 'substring' };
    }
  } else if (compactField === token) {
    return { matched: true, kind: 'substring' };
  }

  const maxDist = getAllowedFuzzyDistance(token.length);
  if (maxDist > 0) {
    for (const w of fieldWords) {
      if (w.length < 3 || Math.abs(w.length - token.length) > maxDist) continue;
      if (damerauLevenshtein(token, w, maxDist) <= maxDist) {
        return { matched: true, kind: 'fuzzy' };
      }
    }
  }

  return { matched: false, kind: 'none' };
}

function scoreFieldMatch(
  tokens: string[],
  normQuery: string,
  compactQuery: string,
  fieldText: string,
  weights: {
    exactPhrase: number;
    compactPhrase: number;
    exactWord: number;
    prefix: number;
    substring: number;
    fuzzy: number;
  },
): { score: number; tokensCovered: boolean[]; matched: boolean } {
  const normField = normalizeGerman(fieldText);
  const compactField = compactAlphaNum(fieldText);
  const words = extractNormalizedWords(fieldText);

  let score = 0;
  let hasCompactHit = false;

  if (normQuery.length >= 2 && normField.includes(normQuery)) {
    score += weights.exactPhrase;
    if (normField === normQuery || normField.startsWith(normQuery)) {
      score += Math.round(weights.exactPhrase * 0.25);
    }
  }

  if (compactQuery.length >= 2 && compactField.includes(compactQuery)) {
    hasCompactHit = true;
    score += weights.compactPhrase;
    if (compactField === compactQuery) {
      score += Math.round(weights.compactPhrase * 0.35);
    }
  }

  const tokensCovered = tokens.map((token) => {
    const q = evaluateTokenInField(token, normField, words, compactField);
    if (q.matched) {
      switch (q.kind) {
        case 'exact_word':
          score += weights.exactWord;
          break;
        case 'prefix':
          score += weights.prefix;
          break;
        case 'substring':
          score += weights.substring;
          break;
        case 'fuzzy':
          score += weights.fuzzy;
          break;
      }
      return true;
    }
    return hasCompactHit;
  });

  return {
    score,
    tokensCovered,
    matched: score > 0 || tokensCovered.some(Boolean),
  };
}

/**
 * Extracts a concise contextual snippet centered around the first query hit in
 * the entry's body text, falling back to a trimmed summary when only metadata matched.
 */
export function extractContextSnippet(
  entry: ManualEntry,
  query: string,
  maxLength = 155,
): string {
  const body = getEntryBodyText(entry);
  if (!query.trim()) {
    return trimSnippet(entry.summary, maxLength);
  }

  const map = buildFoldedIndexMap(body);
  const compact = compactAlphaNum(query);
  const tokens = splitQueryTokens(query);

  let matchStartOrig = -1;

  // Prefer full normalized phrase hit in body
  const normQuery = normalizeGerman(query);
  if (normQuery.length >= 2) {
    const phraseIdx = map.folded.indexOf(normQuery);
    if (phraseIdx >= 0) {
      matchStartOrig = map.origStart[phraseIdx];
    }
  }

  // Fallback: compact query hit (e.g. "B 197" in "B197")
  if (matchStartOrig < 0 && compact.length >= 2) {
    const compactChars: number[] = [];
    let compactStr = '';
    for (let i = 0; i < map.folded.length; i += 1) {
      if (/[a-z0-9]/.test(map.folded[i])) {
        compactStr += map.folded[i];
        compactChars.push(map.origStart[i]);
      }
    }
    const cIdx = compactStr.indexOf(compact);
    if (cIdx >= 0) {
      matchStartOrig = compactChars[cIdx];
    }
  }

  // Fallback: individual token or fuzzy word hit
  if (matchStartOrig < 0) {
    const wordSpans = extractFoldedWordSpans(map);
    for (const token of tokens) {
      if (token.length >= 3) {
        const idx = map.folded.indexOf(token);
        if (idx >= 0) {
          matchStartOrig = map.origStart[idx];
          break;
        }
      }
      const exactSpan = wordSpans.find(
        (ws) => ws.token === token || (token.length >= 2 && ws.token.startsWith(token)),
      );
      if (exactSpan) {
        matchStartOrig = exactSpan.origStart;
        break;
      }
      const maxDist = getAllowedFuzzyDistance(token.length);
      if (maxDist > 0) {
        const fuzzySpan = wordSpans.find(
          (ws) =>
            ws.token.length >= 3 &&
            Math.abs(ws.token.length - token.length) <= maxDist &&
            damerauLevenshtein(token, ws.token, maxDist) <= maxDist,
        );
        if (fuzzySpan) {
          matchStartOrig = fuzzySpan.origStart;
          break;
        }
      }
    }
  }

  if (matchStartOrig < 0) {
    return trimSnippet(entry.summary, maxLength);
  }

  if (body.length <= maxLength) return body;

  const leadingContext = Math.floor(maxLength * 0.35);
  let start = Math.max(0, matchStartOrig - leadingContext);
  if (start > 0) {
    const nextSpace = body.indexOf(' ', start);
    if (nextSpace > 0 && nextSpace < matchStartOrig) {
      start = nextSpace + 1;
    }
  }

  let end = Math.min(body.length, start + maxLength);
  if (end < body.length) {
    const prevSpace = body.lastIndexOf(' ', end);
    if (prevSpace > start + Math.floor(maxLength * 0.5)) {
      end = prevSpace;
    }
  }

  const slice = body.slice(start, end).trim();
  const prefix = start > 0 ? '… ' : '';
  const suffix = end < body.length ? ' …' : '';
  return `${prefix}${slice}${suffix}`;
}

function trimSnippet(text: string, maxLength: number): string {
  const clean = text.trim();
  if (clean.length <= maxLength) return clean;
  const cut = clean.lastIndexOf(' ', maxLength - 2);
  const end = cut > Math.floor(maxLength * 0.5) ? cut : maxLength - 2;
  return `${clean.slice(0, end).trim()} …`;
}

/**
 * Splits `text` into plain and highlighted segments matching the user's query
 * across umlaut folding, compact spacing (e.g. `B 197` <-> `B197`), and typos.
 */
export function getHighlightSegments(
  text: string,
  query: string,
): HighlightSegment[] {
  if (!text) return [];
  const trimmed = query.trim();
  if (!trimmed) return [{ text, highlight: false }];

  const map = buildFoldedIndexMap(text);
  const intervals: Array<[number, number]> = [];

  const normQuery = normalizeGerman(trimmed);
  if (normQuery.length >= 2) {
    let from = 0;
    while (from < map.folded.length) {
      const idx = map.folded.indexOf(normQuery, from);
      if (idx < 0) break;
      const startOrig = map.origStart[idx];
      const endOrig = map.origEnd[idx + normQuery.length - 1];
      intervals.push([startOrig, endOrig]);
      from = idx + normQuery.length;
    }
  }

  const compactQuery = compactAlphaNum(trimmed);
  if (compactQuery.length >= 2) {
    let compactStr = '';
    const cOrigStart: number[] = [];
    const cOrigEnd: number[] = [];
    for (let i = 0; i < map.folded.length; i += 1) {
      if (/[a-z0-9]/.test(map.folded[i])) {
        compactStr += map.folded[i];
        cOrigStart.push(map.origStart[i]);
        cOrigEnd.push(map.origEnd[i]);
      }
    }
    let from = 0;
    while (from < compactStr.length) {
      const idx = compactStr.indexOf(compactQuery, from);
      if (idx < 0) break;
      intervals.push([
        cOrigStart[idx],
        cOrigEnd[idx + compactQuery.length - 1],
      ]);
      from = idx + compactQuery.length;
    }
  }

  const tokens = splitQueryTokens(trimmed);
  const wordSpans = extractFoldedWordSpans(map);

  for (const token of tokens) {
    let tokenMatchedExact = false;

    if (token.length >= 3) {
      let from = 0;
      while (from < map.folded.length) {
        const idx = map.folded.indexOf(token, from);
        if (idx < 0) break;
        intervals.push([
          map.origStart[idx],
          map.origEnd[idx + token.length - 1],
        ]);
        tokenMatchedExact = true;
        from = idx + token.length;
      }
    } else {
      for (const ws of wordSpans) {
        if (ws.token === token || (token.length === 2 && ws.token.startsWith(token))) {
          const endPos =
            ws.token === token
              ? ws.origEnd
              : map.origEnd[ws.foldedStart + token.length - 1];
          intervals.push([ws.origStart, endPos]);
          tokenMatchedExact = true;
        }
      }
    }

    if (!tokenMatchedExact) {
      const maxDist = getAllowedFuzzyDistance(token.length);
      if (maxDist > 0) {
        for (const ws of wordSpans) {
          if (
            ws.token.length >= 3 &&
            Math.abs(ws.token.length - token.length) <= maxDist &&
            damerauLevenshtein(token, ws.token, maxDist) <= maxDist
          ) {
            intervals.push([ws.origStart, ws.origEnd]);
          }
        }
      }
    }
  }

  if (intervals.length === 0) {
    return [{ text, highlight: false }];
  }

  intervals.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const merged: Array<[number, number]> = [];
  for (const iv of intervals) {
    if (iv[0] >= iv[1]) continue;
    const last = merged[merged.length - 1];
    if (!last || iv[0] > last[1]) {
      merged.push([iv[0], iv[1]]);
    } else if (iv[1] > last[1]) {
      last[1] = iv[1];
    }
  }

  const segments: HighlightSegment[] = [];
  let cursor = 0;
  for (const [start, end] of merged) {
    if (start > cursor) {
      segments.push({ text: text.slice(cursor, start), highlight: false });
    }
    segments.push({ text: text.slice(start, end), highlight: true });
    cursor = end;
  }
  if (cursor < text.length) {
    segments.push({ text: text.slice(cursor), highlight: false });
  }

  return segments;
}

/**
 * Searches and ranks manual entries client-side with role/category filtering,
 * weighted title/keyword scoring, umlaut/spacing folding, and typo tolerance.
 */
export function searchManualEntries(
  entries: ManualEntry[],
  options: HelpSearchOptions,
): HelpSearchMatch[] {
  const { query, roleFilter = 'all', categoryFilter = 'all' } = options;

  const filtered = entries.filter((entry) => {
    if (roleFilter !== 'all' && !entry.roles.includes(roleFilter)) {
      return false;
    }
    if (categoryFilter !== 'all' && entry.category !== categoryFilter) {
      return false;
    }
    return true;
  });

  const trimmed = query.trim();
  if (!trimmed) {
    return filtered.map((entry) => ({
      entry,
      score: 0,
      matchedIn: [],
      snippet: entry.summary,
      matchedKeywords: [],
    }));
  }

  const normQuery = normalizeGerman(trimmed);
  const compactQuery = compactAlphaNum(trimmed);
  const tokens = splitQueryTokens(trimmed);
  if (tokens.length === 0 && compactQuery.length === 0) {
    return [];
  }

  const results: HelpSearchMatch[] = [];

  for (const entry of filtered) {
    const titleRes = scoreFieldMatch(tokens, normQuery, compactQuery, entry.title, {
      exactPhrase: 42,
      compactPhrase: 34,
      exactWord: 22,
      prefix: 16,
      substring: 11,
      fuzzy: 6,
    });

    let keywordScore = 0;
    const matchedKeywords: string[] = [];
    const kwTokensCovered = new Array<boolean>(tokens.length).fill(false);

    for (const kw of entry.keywords) {
      const kwRes = scoreFieldMatch(tokens, normQuery, compactQuery, kw, {
        exactPhrase: 34,
        compactPhrase: 28,
        exactWord: 18,
        prefix: 13,
        substring: 9,
        fuzzy: 5,
      });
      if (kwRes.score > 0) {
        matchedKeywords.push(kw);
        keywordScore += kwRes.score;
      }
      kwRes.tokensCovered.forEach((hit, idx) => {
        if (hit) kwTokensCovered[idx] = true;
      });
    }
    // Cap cumulative keyword bonuses across many synonym hits on the same entry
    // while keeping strong keyword precedence over plain body matches.
    const cappedKeywordScore = Math.min(keywordScore, 80);

    const categoryMeta = HELP_CATEGORY_MAP[entry.category];
    const categoryText = `${categoryMeta?.label ?? entry.category} ${entry.id.replace(/[-_]/g, ' ')}`;
    const catRes = scoreFieldMatch(tokens, normQuery, compactQuery, categoryText, {
      exactPhrase: 14,
      compactPhrase: 12,
      exactWord: 8,
      prefix: 6,
      substring: 4,
      fuzzy: 2,
    });

    const bodyText = getEntryBodyText(entry);
    const bodyRes = scoreFieldMatch(tokens, normQuery, compactQuery, bodyText, {
      exactPhrase: 8,
      compactPhrase: 6,
      exactWord: 3.5,
      prefix: 2.5,
      substring: 1.8,
      fuzzy: 1,
    });

    const allTokensCovered = tokens.every(
      (_, idx) =>
        titleRes.tokensCovered[idx] ||
        kwTokensCovered[idx] ||
        catRes.tokensCovered[idx] ||
        bodyRes.tokensCovered[idx],
    );

    if (!allTokensCovered) continue;

    const totalScore =
      titleRes.score + cappedKeywordScore + catRes.score + bodyRes.score;
    if (totalScore <= 0) continue;

    const matchedIn: HelpSearchMatch['matchedIn'] = [];
    if (titleRes.score > 0) matchedIn.push('title');
    if (cappedKeywordScore > 0) matchedIn.push('keywords');
    if (catRes.score > 0) matchedIn.push('category');
    if (bodyRes.score > 0) matchedIn.push('body');

    results.push({
      entry,
      score: totalScore,
      matchedIn,
      snippet: extractContextSnippet(entry, trimmed),
      matchedKeywords,
    });
  }

  results.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    return a.entry.title.localeCompare(b.entry.title, 'de');
  });

  return results;
}
