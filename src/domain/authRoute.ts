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
