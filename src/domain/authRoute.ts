export type AuthViewMode = 'login' | 'register' | 'verify';

/**
 * Resolves an explicit login/register/verify tab from URL hash or query string.
 */
export function extractAuthModeFromLocation(loc: {
  hash?: string;
  search?: string;
}): AuthViewMode | null {
  const rawHash = (loc.hash || '').trim().toLowerCase();
  const hashClean = rawHash.replace(/^#\/?/, '').split('?')[0].trim();

  if (hashClean === 'register' || hashClean === 'registrieren') return 'register';
  if (hashClean === 'login' || hashClean === 'anmelden') return 'login';
  if (hashClean === 'verify') return 'verify';

  if (loc.search) {
    const mode = new URLSearchParams(loc.search).get('mode')?.trim().toLowerCase();
    if (mode === 'register' || mode === 'registrieren') return 'register';
    if (mode === 'login' || mode === 'anmelden') return 'login';
    if (mode === 'verify') return 'verify';
  }

  return null;
}

/**
 * Extracts a reminder unsubscribe token from hash or query parameters.
 */
export function extractUnsubscribeTokenFromUrl(): string | null {
  if (typeof window === 'undefined') return null;
  const hash = window.location.hash || '';
  if (hash.includes('unsubscribe-reminders')) {
    const qIdx = hash.indexOf('?');
    if (qIdx >= 0) {
      const tok = new URLSearchParams(hash.slice(qIdx + 1)).get('token')?.trim();
      if (tok) return tok;
    }
  }
  const searchTok = new URLSearchParams(window.location.search)
    .get('unsubscribe_token')
    ?.trim();
  return searchTok || null;
}

/**
 * Extracts a short-notice gap filler offer token from query or hash parameters.
 */
export function extractShortNoticeOfferTokenFromUrl(): string | null {
  if (typeof window === 'undefined') return null;
  const searchTok = new URLSearchParams(window.location.search)
    .get('short_notice_offer')
    ?.trim();
  if (searchTok) return searchTok;
  const hash = window.location.hash || '';
  if (hash.includes('short-notice-offer')) {
    const qIdx = hash.indexOf('?');
    if (qIdx >= 0) {
      const tok = new URLSearchParams(hash.slice(qIdx + 1)).get('token')?.trim();
      if (tok) return tok;
    }
  }
  return null;
}
