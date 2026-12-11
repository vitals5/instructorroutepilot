import deMessages from './locales/de';
import { normalizeSupportedLanguage, type SupportedLanguage, type TranslationDictionary } from './types';

const BUNDLE_CACHE_PREFIX = 'irp_i18n_bundle_';
const BUNDLE_CACHE_VERSION = '_v1';

const loadedBundles = new Map<SupportedLanguage, TranslationDictionary>([
  ['de', deMessages],
]);
const pendingLoads = new Map<SupportedLanguage, Promise<TranslationDictionary>>();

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
  params?: Record<string, string | number>,
): string {
  if (!params) return template;
  return template.replace(/\{\{(\w+)\}\}/g, (_match, key: string) => {
    const val = params[key];
    return val === undefined || val === null ? '' : String(val);
  });
}
