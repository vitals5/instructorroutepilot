import { describe, expect, it } from 'vitest';
import {
  clearStoredConsent,
  CONSENT_POLICY_VERSION,
  CONSENT_STORAGE_KEY,
  createConsentPreferences,
  getDefaultConsentPreferences,
  getLegalHashForDoc,
  hasExternalMapsConsent,
  hasExternalSecurityConsent,
  loadStoredConsent,
  parseLegalRouteFromLocation,
  saveStoredConsent,
} from '../legal/consentStorage';

function createMemoryStorage() {
  const map = new Map<string, string>();
  return {
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => {
      map.set(k, v);
    },
    removeItem: (k: string) => {
      map.delete(k);
    },
  };
}

describe('TDDDG / GDPR consent storage defaults and lifecycle', () => {
  it('defaults optional third-party services to false before explicit opt-in', () => {
    const store = createMemoryStorage();
    const defaults = getDefaultConsentPreferences();

    expect(defaults.necessary).toBe(true);
    expect(defaults.externalMaps).toBe(false);
    expect(defaults.externalSecurity).toBe(false);
    expect(defaults.decided).toBe(false);

    expect(loadStoredConsent(store)).toBeNull();
    expect(hasExternalMapsConsent(store)).toBe(false);
    expect(hasExternalSecurityConsent(store)).toBe(false);
  });

  it('persists necessary-only without enabling third-party maps or turnstile', () => {
    const store = createMemoryStorage();
    const choice = createConsentPreferences('necessary');
    saveStoredConsent(choice, store);

    const loaded = loadStoredConsent(store);
    expect(loaded).not.toBeNull();
    expect(loaded?.version).toBe(CONSENT_POLICY_VERSION);
    expect(loaded?.necessary).toBe(true);
    expect(loaded?.externalMaps).toBe(false);
    expect(loaded?.externalSecurity).toBe(false);
    expect(loaded?.decided).toBe(true);

    expect(hasExternalMapsConsent(store)).toBe(false);
    expect(hasExternalSecurityConsent(store)).toBe(false);
  });

  it('persists accept-all and custom granular preferences and supports revocation', () => {
    const store = createMemoryStorage();
    saveStoredConsent(createConsentPreferences('all'), store);

    expect(hasExternalMapsConsent(store)).toBe(true);
    expect(hasExternalSecurityConsent(store)).toBe(true);

    // Granular toggle: keep maps, disable turnstile
    saveStoredConsent(
      createConsentPreferences({ externalMaps: true, externalSecurity: false }),
      store,
    );
    expect(hasExternalMapsConsent(store)).toBe(true);
    expect(hasExternalSecurityConsent(store)).toBe(false);

    // Revoke / reset
    clearStoredConsent(store);
    expect(loadStoredConsent(store)).toBeNull();
    expect(hasExternalMapsConsent(store)).toBe(false);
    expect(hasExternalSecurityConsent(store)).toBe(false);
  });

  it('ignores corrupted or outdated version records in localStorage', () => {
    const store = createMemoryStorage();
    store.setItem(CONSENT_STORAGE_KEY, '{broken json');
    expect(loadStoredConsent(store)).toBeNull();

    store.setItem(
      CONSENT_STORAGE_KEY,
      JSON.stringify({ version: '0.9', externalMaps: true, decided: true }),
    );
    expect(loadStoredConsent(store)).toBeNull();
    expect(hasExternalMapsConsent(store)).toBe(false);
  });
});

describe('Legal deep-link route parsing', () => {
  it('parses German and English paths, hashes, and query parameters', () => {
    expect(parseLegalRouteFromLocation({ pathname: '/impressum' })).toBe('imprint');
    expect(parseLegalRouteFromLocation({ pathname: '/datenschutz' })).toBe('privacy');
    expect(parseLegalRouteFromLocation({ pathname: '/agb' })).toBe('terms');
    expect(parseLegalRouteFromLocation({ pathname: '/avv' })).toBe('dpa_avv');

    expect(parseLegalRouteFromLocation({ hash: '#/impressum' })).toBe('imprint');
    expect(parseLegalRouteFromLocation({ hash: '#/datenschutz' })).toBe('privacy');
    expect(parseLegalRouteFromLocation({ hash: '#/agb' })).toBe('terms');
    expect(parseLegalRouteFromLocation({ hash: '#/avv' })).toBe('dpa_avv');

    expect(parseLegalRouteFromLocation({ search: '?legal=terms' })).toBe('terms');
    expect(parseLegalRouteFromLocation({ pathname: '/verify-email', hash: '#/verify-email?token=abc' })).toBeNull();
  });

  it('maps legal document types back to canonical hashes', () => {
    expect(getLegalHashForDoc('imprint')).toBe('#/impressum');
    expect(getLegalHashForDoc('privacy')).toBe('#/datenschutz');
    expect(getLegalHashForDoc('terms')).toBe('#/agb');
    expect(getLegalHashForDoc('dpa_avv')).toBe('#/avv');
  });
});
