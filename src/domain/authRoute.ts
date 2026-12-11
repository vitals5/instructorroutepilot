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

/**
 * Extracts an auto slot-swap offer token from query or hash parameters (`#/slot-swap-offer?token=...`).
 */
export function extractSlotSwapOfferTokenFromUrl(loc?: {
  search?: string;
  hash?: string;
}): string | null {
  const src = loc ?? (typeof window !== 'undefined' ? window.location : null);
  if (!src) return null;
  const searchTok = src.search
    ? new URLSearchParams(src.search).get('slot_swap_offer')?.trim()
    : '';
  if (searchTok) return searchTok;
  const hash = src.hash || '';
  if (hash.includes('slot-swap-offer')) {
    const qIdx = hash.indexOf('?');
    if (qIdx >= 0) {
      const tok = new URLSearchParams(hash.slice(qIdx + 1)).get('token')?.trim();
      if (tok) return tok;
    }
  }
  return null;
}

/**
 * Extracts a Double-Opt-In confirmation token from hash (`#/messaging-opt-in?token=...`) or query (`?messaging_opt_in=...`).
 */
export function extractMessagingOptInTokenFromUrl(loc?: {
  search?: string;
  hash?: string;
}): string | null {
  const src = loc ?? (typeof window !== 'undefined' ? window.location : null);
  if (!src) return null;
  const searchTok = src.search
    ? new URLSearchParams(src.search).get('messaging_opt_in')?.trim()
    : '';
  if (searchTok) return searchTok;
  const hash = src.hash || '';
  if (hash.includes('messaging-opt-in')) {
    const qIdx = hash.indexOf('?');
    if (qIdx >= 0) {
      const tok = new URLSearchParams(hash.slice(qIdx + 1)).get('token')?.trim();
      if (tok) return tok;
    }
  }
  return null;
}
