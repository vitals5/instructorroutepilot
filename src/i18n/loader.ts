import deMessages from './locales/de';
import { normalizeSupportedLanguage, type SupportedLanguage, type TranslationDictionary } from './types';
import type { UiPhraseMap } from './uiPhrases/types';

const BUNDLE_CACHE_PREFIX = 'irp_i18n_bundle_';
const PHRASES_CACHE_PREFIX = 'irp_i18n_phrases_';
const BUNDLE_CACHE_VERSION = '_v2';

const loadedBundles = new Map<SupportedLanguage, TranslationDictionary>([
  ['de', deMessages],
]);
const pendingLoads = new Map<SupportedLanguage, Promise<TranslationDictionary>>();

const EMPTY_PHRASES: UiPhraseMap = {};
const loadedPhrases = new Map<SupportedLanguage, UiPhraseMap>([
  ['de', EMPTY_PHRASES],
]);
const pendingPhraseLoads = new Map<SupportedLanguage, Promise<UiPhraseMap>>();

function readCachedBundleFromStorage(lang: SupportedLanguage): TranslationDictionary | null {
  try {
    if (typeof localStorage === 'undefined') return null;
    const raw = localStorage.getItem(`${BUNDLE_CACHE_PREFIX}${lang}${BUNDLE_CACHE_VERSION}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<TranslationDictionary> | null;
    if (!parsed || typeof parsed !== 'object') return null;
    return {
      ...deMessages,
      ...parsed,
    };
  } catch {
    return null;
  }
}

function writeCachedBundleToStorage(
  lang: SupportedLanguage,
  bundle: TranslationDictionary,
): void {
  try {
    if (typeof localStorage === 'undefined' || lang === 'de') return;
    localStorage.setItem(
      `${BUNDLE_CACHE_PREFIX}${lang}${BUNDLE_CACHE_VERSION}`,
      JSON.stringify(bundle),
    );
  } catch {
    // ignore storage quota errors
  }
}

export function getCachedLocaleBundle(lang: SupportedLanguage): TranslationDictionary {
  const safe = normalizeSupportedLanguage(lang);
  const inMem = loadedBundles.get(safe);
  if (inMem) return inMem;
  const fromStorage = readCachedBundleFromStorage(safe);
  if (fromStorage) {
    loadedBundles.set(safe, fromStorage);
    return fromStorage;
  }
  return deMessages;
}

async function importLocaleModule(lang: SupportedLanguage): Promise<TranslationDictionary> {
  switch (lang) {
    case 'en': {
      const mod = await import('./locales/en');
      return mod.default;
    }
    case 'tr': {
      const mod = await import('./locales/tr');
      return mod.default;
    }
    case 'ar': {
      const mod = await import('./locales/ar');
      return mod.default;
    }
    case 'ru': {
      const mod = await import('./locales/ru');
      return mod.default;
    }
    case 'uk': {
      const mod = await import('./locales/uk');
      return mod.default;
    }
    default:
      return deMessages;
  }
}

export async function loadLocaleBundle(lang: SupportedLanguage): Promise<TranslationDictionary> {
  const safe = normalizeSupportedLanguage(lang);
  const existing = loadedBundles.get(safe);
  if (existing) return existing;

  const inflight = pendingLoads.get(safe);
  if (inflight) return inflight;

  const promise = importLocaleModule(safe)
    .then((dict) => {
      const merged: TranslationDictionary = {
        ...deMessages,
        ...dict,
      };
      loadedBundles.set(safe, merged);
      writeCachedBundleToStorage(safe, merged);
      return merged;
    })
    .catch(() => getCachedLocaleBundle(safe))
    .finally(() => {
      pendingLoads.delete(safe);
    });

  pendingLoads.set(safe, promise);
  return promise;
}

export function interpolate(
  template: string,
  params?: Record<string, string | number | null | undefined>,
): string {
  if (!params) return template;
  return template.replace(/\{\{(\w+)\}\}/g, (_match, key: string) => {
    const val = params[key];
    return val === undefined || val === null ? '' : String(val);
  });
}

function readCachedPhrasesFromStorage(lang: SupportedLanguage): UiPhraseMap | null {
  try {
    if (typeof localStorage === 'undefined') return null;
    const raw = localStorage.getItem(`${PHRASES_CACHE_PREFIX}${lang}${BUNDLE_CACHE_VERSION}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as UiPhraseMap | null;
    if (!parsed || typeof parsed !== 'object') return null;
    return parsed;
  } catch {
    return null;
  }
}

function writeCachedPhrasesToStorage(lang: SupportedLanguage, phrases: UiPhraseMap): void {
  try {
    if (typeof localStorage === 'undefined' || lang === 'de') return;
    localStorage.setItem(
      `${PHRASES_CACHE_PREFIX}${lang}${BUNDLE_CACHE_VERSION}`,
      JSON.stringify(phrases),
    );
  } catch {
    // ignore storage quota errors
  }
}

export function getCachedUiPhrases(lang: SupportedLanguage): UiPhraseMap {
  const safe = normalizeSupportedLanguage(lang);
  if (safe === 'de') return EMPTY_PHRASES;
  const inMem = loadedPhrases.get(safe);
  if (inMem) return inMem;
  const fromStorage = readCachedPhrasesFromStorage(safe);
  if (fromStorage) {
    loadedPhrases.set(safe, fromStorage);
    return fromStorage;
  }
  return EMPTY_PHRASES;
}

async function importUiPhrasesModule(lang: SupportedLanguage): Promise<UiPhraseMap> {
  switch (lang) {
    case 'en': {
      const mod = await import('./uiPhrases/en');
      return mod.default;
    }
    case 'tr': {
      const mod = await import('./uiPhrases/tr');
      return mod.default;
    }
    case 'ar': {
      const mod = await import('./uiPhrases/ar');
      return mod.default;
    }
    case 'ru': {
      const mod = await import('./uiPhrases/ru');
      return mod.default;
    }
    case 'uk': {
      const mod = await import('./uiPhrases/uk');
      return mod.default;
    }
    default:
      return EMPTY_PHRASES;
  }
}

export async function loadUiPhrases(lang: SupportedLanguage): Promise<UiPhraseMap> {
  const safe = normalizeSupportedLanguage(lang);
  if (safe === 'de') return EMPTY_PHRASES;
  const existing = loadedPhrases.get(safe);
  if (existing) return existing;

  const inflight = pendingPhraseLoads.get(safe);
  if (inflight) return inflight;

  const promise = importUiPhrasesModule(safe)
    .then((phrases) => {
      loadedPhrases.set(safe, phrases);
      writeCachedPhrasesToStorage(safe, phrases);
      return phrases;
    })
    .catch(() => getCachedUiPhrases(safe))
    .finally(() => {
      pendingPhraseLoads.delete(safe);
    });

  pendingPhraseLoads.set(safe, promise);
  return promise;
}

const LEADING_AFFIXES = ['+ ', '• ', '← ', '→ '] as const;
const TRAILING_AFFIXES = [' *', ':', '…', '?', '!', '.'] as const;

export function translateUiPhrase(
  phrases: UiPhraseMap,
  lang: SupportedLanguage,
  deText: string,
  params?: Record<string, string | number | null | undefined>,
): string {
  if (!deText || lang === 'de') {
    return interpolate(deText, params);
  }

  const leadingWs = /^\s/.test(deText) ? ' ' : '';
  const trailingWs = /\s$/.test(deText) ? ' ' : '';
  const norm = deText.replace(/\s+/g, ' ').trim();
  if (!norm) {
    return deText;
  }

  let resolved = phrases[norm];
  if (resolved === undefined) {
    for (const prefix of LEADING_AFFIXES) {
      if (norm.startsWith(prefix)) {
        const inner = norm.slice(prefix.length).trim();
        if (inner && phrases[inner] !== undefined) {
          resolved = `${prefix}${phrases[inner]}`;
          break;
        }
      }
    }
  }
  if (resolved === undefined) {
    for (const suffix of TRAILING_AFFIXES) {
      if (norm.endsWith(suffix)) {
        const inner = norm.slice(0, -suffix.length).trim();
        if (inner && phrases[inner] !== undefined) {
          resolved = `${phrases[inner]}${suffix}`;
          break;
        }
      }
    }
  }

  return `${leadingWs}${interpolate(resolved ?? norm, params)}${trailingWs}`;
}
