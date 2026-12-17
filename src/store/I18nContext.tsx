import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import {
  getCachedLocaleBundle,
  getCachedUiPhrases,
  interpolate,
  loadLocaleBundle,
  loadUiPhrases,
  translateUiPhrase,
} from '../i18n/loader';
import deMessages from '../i18n/locales/de';
import {
  isRtlLanguage,
  isSupportedLanguage,
  normalizeSupportedLanguage,
  SUPPORTED_LANGUAGE_META,
  type SupportedLanguage,
  type SupportedLanguageMeta,
  type TranslationDictionary,
  type TranslationKey,
} from '../i18n/types';
import type { UiPhraseMap } from '../i18n/uiPhrases/types';
import { apiUpdateUserLanguage } from '../services/apiClient';
import { useAuth } from './AuthContext';

const UI_LANG_STORAGE_KEY = 'irp_ui_language';

function readLanguageFromUrl(): SupportedLanguage | null {
  try {
    if (typeof window === 'undefined') return null;
    const searchParams = new URLSearchParams(window.location.search);
    const fromSearch = searchParams.get('lang');
    if (fromSearch && isSupportedLanguage(fromSearch.trim().toLowerCase())) {
      return fromSearch.trim().toLowerCase() as SupportedLanguage;
    }
    const hash = window.location.hash || '';
    const qIdx = hash.indexOf('?');
    if (qIdx >= 0) {
      const hashParams = new URLSearchParams(hash.slice(qIdx + 1));
      const fromHash = hashParams.get('lang');
      if (fromHash && isSupportedLanguage(fromHash.trim().toLowerCase())) {
        return fromHash.trim().toLowerCase() as SupportedLanguage;
      }
    }
  } catch {
    // ignore URL parse issues
  }
  return null;
}

function readLanguageFromStorage(): SupportedLanguage | null {
  try {
    if (typeof localStorage === 'undefined') return null;
    const raw = localStorage.getItem(UI_LANG_STORAGE_KEY);
    if (raw && isSupportedLanguage(raw.trim().toLowerCase())) {
      return raw.trim().toLowerCase() as SupportedLanguage;
    }
  } catch {
    // ignore storage issues
  }
  return null;
}

function writeLanguageToStorage(lang: SupportedLanguage): void {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(UI_LANG_STORAGE_KEY, lang);
  } catch {
    // ignore
  }
}

export interface I18nContextValue {
  language: SupportedLanguage;
  languageMeta: SupportedLanguageMeta;
  isRtl: boolean;
  isLoadingLocale: boolean;
  t: (key: TranslationKey, params?: Record<string, string | number | null | undefined>) => string;
  tr: (deText: string, params?: Record<string, string | number | null | undefined>) => string;
  setLanguage: (
    nextLang: SupportedLanguage,
    options?: { persistToServer?: boolean },
  ) => Promise<void>;
  formatDateLocalized: (isoDate: string | null | undefined) => string;
  formatWeekdayShortLocalized: (isoDate: string | null | undefined) => string;
}

const I18nContext = createContext<I18nContextValue | null>(null);

export const I18nProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { user, updatePreferredLanguage } = useAuth();
  const [urlOverrideLang] = useState<SupportedLanguage | null>(() => readLanguageFromUrl());
  const [language, setLanguageState] = useState<SupportedLanguage>(() => {
    return urlOverrideLang ?? readLanguageFromStorage() ?? 'de';
  });
  const [bundle, setBundle] = useState<TranslationDictionary>(() =>
    getCachedLocaleBundle(urlOverrideLang ?? readLanguageFromStorage() ?? 'de'),
  );
  const [phrases, setPhrases] = useState<UiPhraseMap>(() =>
    getCachedUiPhrases(urlOverrideLang ?? readLanguageFromStorage() ?? 'de'),
  );
  const [isLoadingLocale, setIsLoadingLocale] = useState(false);

  // Sync URL override -> storage on mount if explicitly provided in link (?lang=ar)
  useEffect(() => {
    if (urlOverrideLang) {
      writeLanguageToStorage(urlOverrideLang);
    }
  }, [urlOverrideLang]);

  // Sync authenticated user preference when user loads / changes (unless deep-link had ?lang=)
  useEffect(() => {
    if (!user?.preferredLanguage) return;
    const userLang = normalizeSupportedLanguage(user.preferredLanguage);
    if (urlOverrideLang) return;
    setLanguageState((prev) => {
      if (prev === userLang) return prev;
      writeLanguageToStorage(userLang);
      return userLang;
    });
  }, [user?.id, user?.preferredLanguage, urlOverrideLang]);

  // Load locale chunk lazily + update <html lang="..." dir="...">
  useEffect(() => {
    let cancelled = false;
    const dir = isRtlLanguage(language) ? 'rtl' : 'ltr';
    if (typeof document !== 'undefined') {
      document.documentElement.lang = language;
      document.documentElement.dir = dir;
    }

    if (language === 'de') {
      setBundle(deMessages);
      setPhrases({});
      setIsLoadingLocale(false);
      return;
    }

    setBundle(getCachedLocaleBundle(language));
    setPhrases(getCachedUiPhrases(language));
    setIsLoadingLocale(true);
    void Promise.all([loadLocaleBundle(language), loadUiPhrases(language)]).then(
      ([loaded, loadedUiPhrases]) => {
        if (!cancelled) {
          setBundle(loaded);
          setPhrases(loadedUiPhrases);
          setIsLoadingLocale(false);
        }
      },
    );

    return () => {
      cancelled = true;
    };
  }, [language]);

  const setLanguage = useCallback(
    async (nextLang: SupportedLanguage, options?: { persistToServer?: boolean }) => {
      const normalized = normalizeSupportedLanguage(nextLang);
      writeLanguageToStorage(normalized);
      setLanguageState(normalized);
      const [loaded, loadedUiPhrases] = await Promise.all([
        loadLocaleBundle(normalized),
        loadUiPhrases(normalized),
      ]);
      setBundle(loaded);
      setPhrases(loadedUiPhrases);
      if (user && options?.persistToServer !== false) {
        updatePreferredLanguage(normalized);
        try {
          await apiUpdateUserLanguage(normalized);
        } catch {
          // Keep client preference even when offline; server will sync when reachable
        }
      }
    },
    [user, updatePreferredLanguage],
  );

  const t = useCallback(
    (key: TranslationKey, params?: Record<string, string | number | null | undefined>): string => {
      const template = bundle[key] ?? deMessages[key] ?? key;
      return interpolate(template, params);
    },
    [bundle],
  );

  const tr = useCallback(
    (deText: string, params?: Record<string, string | number | null | undefined>): string =>
      translateUiPhrase(phrases, language, deText, params),
    [phrases, language],
  );

  const languageMeta = SUPPORTED_LANGUAGE_META[language] ?? SUPPORTED_LANGUAGE_META.de;
  const isRtl = languageMeta.dir === 'rtl';

  const formatDateLocalized = useCallback(
    (isoDate: string | null | undefined): string => {
      if (!isoDate) return '—';
      const clean = isoDate.slice(0, 10);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(clean)) return isoDate;
      try {
        const dt = new Date(`${clean}T12:00:00Z`);
        return new Intl.DateTimeFormat(languageMeta.localeTag, {
          timeZone: 'UTC',
          day: '2-digit',
          month: '2-digit',
          year: 'numeric',
        }).format(dt);
      } catch {
        return clean;
      }
    },
    [languageMeta.localeTag],
  );

  const formatWeekdayShortLocalized = useCallback(
    (isoDate: string | null | undefined): string => {
      if (!isoDate) return '—';
      const clean = isoDate.slice(0, 10);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(clean)) return isoDate;
      try {
        const dt = new Date(`${clean}T12:00:00Z`);
        return new Intl.DateTimeFormat(languageMeta.localeTag, {
          timeZone: 'UTC',
          weekday: 'short',
        }).format(dt);
      } catch {
        return '';
      }
    },
    [languageMeta.localeTag],
  );

  return (
    <I18nContext.Provider
      value={{
        language,
        languageMeta,
        isRtl,
        isLoadingLocale,
        t,
        tr,
        setLanguage,
        formatDateLocalized,
        formatWeekdayShortLocalized,
      }}
    >
      {children}
    </I18nContext.Provider>
  );
};

export function useI18n(): I18nContextValue {
  const ctx = useContext(I18nContext);
  if (ctx) return ctx;
  return {
    language: 'de',
    languageMeta: SUPPORTED_LANGUAGE_META.de,
    isRtl: false,
    isLoadingLocale: false,
    t: (key, params) => interpolate(deMessages[key] ?? key, params),
    tr: (deText, params) => interpolate(deText, params),
    setLanguage: async () => undefined,
    formatDateLocalized: (iso) => iso ?? '—',
    formatWeekdayShortLocalized: () => '',
  };
}
