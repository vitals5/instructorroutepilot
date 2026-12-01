export type LandingTheme = 'light' | 'dark';

export const LANDING_THEME_STORAGE_KEY = 'irp_landing_theme_v1';

interface StorageLike {
  getItem: (key: string) => string | null;
  setItem: (key: string, value: string) => void;
}

function getSafeStorage(storage?: StorageLike | null): StorageLike | null {
  if (storage !== undefined) return storage;
  if (typeof window !== 'undefined' && window.localStorage) {
    return window.localStorage;
  }
  return null;
}

/**
 * Resolves the initial landing page theme from localStorage or OS prefers-color-scheme.
 */
export function resolveInitialLandingTheme(
  storage?: StorageLike | null,
  prefersDark?: boolean,
): LandingTheme {
  const store = getSafeStorage(storage);
  try {
    const saved = store?.getItem(LANDING_THEME_STORAGE_KEY);
    if (saved === 'dark' || saved === 'light') {
      return saved;
    }
  } catch {
    // Ignore storage read errors
  }

  if (typeof prefersDark === 'boolean') {
    return prefersDark ? 'dark' : 'light';
  }
  if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
    return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  }
  return 'light';
}

/**
 * Persists the explicit user landing theme preference cleanly.
 */
export function saveLandingTheme(theme: LandingTheme, storage?: StorageLike | null): void {
  const store = getSafeStorage(storage);
  if (!store) return;
  try {
    store.setItem(LANDING_THEME_STORAGE_KEY, theme);
  } catch {
    // Ignore storage write errors
  }
}

/**
 * Applies the selected landing theme class and color-scheme on <html>.
 */
export function applyLandingThemeToDocument(theme: LandingTheme): void {
  if (typeof document === 'undefined') return;
  document.documentElement.classList.toggle('dark', theme === 'dark');
  document.documentElement.style.colorScheme = theme;
}
