export const CONSENT_STORAGE_KEY = 'irp_consent_v1';
export const CONSENT_POLICY_VERSION = '1.0';

export interface ConsentPreferences {
  version: string;
  necessary: true;
  externalMaps: boolean;
  externalSecurity: boolean;
  decided: boolean;
  updatedAt: string | null;
}

export type ConsentChoiceInput =
  | 'all'
  | 'necessary'
  | {
      externalMaps: boolean;
      externalSecurity: boolean;
    };

export type ParsedLegalRoute = 'imprint' | 'privacy' | 'terms' | 'dpa_avv' | null;

export function getDefaultConsentPreferences(): ConsentPreferences {
  return {
    version: CONSENT_POLICY_VERSION,
    necessary: true,
    externalMaps: false,
    externalSecurity: false,
    decided: false,
    updatedAt: null,
  };
}

function getSafeStorage(storage?: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> | null) {
  if (storage !== undefined) return storage;
  if (typeof window !== 'undefined' && window.localStorage) {
    return window.localStorage;
  }
  return null;
}

export function loadStoredConsent(
  storage?: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> | null,
): ConsentPreferences | null {
  const store = getSafeStorage(storage);
  if (!store) return null;
  try {
    const raw = store.getItem(CONSENT_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<ConsentPreferences>;
    if (typeof parsed !== 'object' || parsed === null) return null;
    if (parsed.version !== CONSENT_POLICY_VERSION || parsed.decided !== true) {
      return null;
    }
    return {
      version: CONSENT_POLICY_VERSION,
      necessary: true,
      externalMaps: Boolean(parsed.externalMaps),
      externalSecurity: Boolean(parsed.externalSecurity),
      decided: true,
      updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : null,
    };
  } catch {
    return null;
  }
}

export function createConsentPreferences(choice: ConsentChoiceInput): ConsentPreferences {
  const now = new Date().toISOString();
  if (choice === 'all') {
    return {
      version: CONSENT_POLICY_VERSION,
      necessary: true,
      externalMaps: true,
      externalSecurity: true,
      decided: true,
      updatedAt: now,
    };
  }
  if (choice === 'necessary') {
    return {
      version: CONSENT_POLICY_VERSION,
      necessary: true,
      externalMaps: false,
      externalSecurity: false,
      decided: true,
      updatedAt: now,
    };
  }
  return {
    version: CONSENT_POLICY_VERSION,
    necessary: true,
    externalMaps: Boolean(choice.externalMaps),
    externalSecurity: Boolean(choice.externalSecurity),
    decided: true,
    updatedAt: now,
  };
}

export function saveStoredConsent(
  prefs: ConsentPreferences,
  storage?: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> | null,
): ConsentPreferences {
  const normalized: ConsentPreferences = {
    version: CONSENT_POLICY_VERSION,
    necessary: true,
    externalMaps: Boolean(prefs.externalMaps),
    externalSecurity: Boolean(prefs.externalSecurity),
    decided: Boolean(prefs.decided),
    updatedAt: prefs.updatedAt ?? new Date().toISOString(),
  };
  const store = getSafeStorage(storage);
  if (store) {
    try {
      store.setItem(CONSENT_STORAGE_KEY, JSON.stringify(normalized));
    } catch {
      // Storage quota / privacy mode fallback
    }
  }
  return normalized;
}

export function clearStoredConsent(
  storage?: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> | null,
): void {
  const store = getSafeStorage(storage);
  if (store) {
    try {
      store.removeItem(CONSENT_STORAGE_KEY);
    } catch {
      // Ignore storage removal errors
    }
  }
}

export function hasExternalMapsConsent(
  storage?: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> | null,
): boolean {
  return Boolean(loadStoredConsent(storage)?.externalMaps);
}

export function hasExternalSecurityConsent(
  storage?: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> | null,
): boolean {
  return Boolean(loadStoredConsent(storage)?.externalSecurity);
}

const SLUG_TO_LEGAL_DOC: Record<string, Exclude<ParsedLegalRoute, null>> = {
  impressum: 'imprint',
  imprint: 'imprint',
  datenschutz: 'privacy',
  privacy: 'privacy',
  agb: 'terms',
  nutzungsbedingungen: 'terms',
  terms: 'terms',
  avv: 'dpa_avv',
  dpa: 'dpa_avv',
};

export function parseLegalRouteFromLocation(loc: {
  pathname?: string;
  hash?: string;
  search?: string;
}): ParsedLegalRoute {
  const searchParams = new URLSearchParams(loc.search || '');
  const queryLegal = searchParams.get('legal')?.trim().toLowerCase();
  if (queryLegal && SLUG_TO_LEGAL_DOC[queryLegal]) {
    return SLUG_TO_LEGAL_DOC[queryLegal];
  }

  const hashSlug = (loc.hash || '').replace(/^#\/?/, '').trim().toLowerCase().split('/')[0];
  if (hashSlug && SLUG_TO_LEGAL_DOC[hashSlug]) {
    return SLUG_TO_LEGAL_DOC[hashSlug];
  }

  const segments = (loc.pathname || '')
    .split('/')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
  const lastSegment = segments[segments.length - 1];
  if (lastSegment && SLUG_TO_LEGAL_DOC[lastSegment]) {
    return SLUG_TO_LEGAL_DOC[lastSegment];
  }

  return null;
}

export function getLegalHashForDoc(docType: Exclude<ParsedLegalRoute, null>): string {
  switch (docType) {
    case 'imprint':
      return '#/impressum';
    case 'privacy':
      return '#/datenschutz';
    case 'terms':
      return '#/agb';
    case 'dpa_avv':
      return '#/avv';
  }
}
