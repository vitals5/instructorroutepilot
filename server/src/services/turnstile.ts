export const CAPTCHA_FAILURE_THRESHOLD = 3;

export interface TurnstileConfig {
  enabled: boolean;
  siteKey: string;
  secretKey: string;
}

type TurnstileVerifier = (token: string, remoteIp: string) => Promise<boolean>;

let testVerifierOverride: TurnstileVerifier | null = null;

export function getTurnstileConfig(): TurnstileConfig {
  const secretKey = process.env.TURNSTILE_SECRET_KEY?.trim() || '';
  const siteKey = process.env.TURNSTILE_SITE_KEY?.trim() || '';
  return {
    enabled: Boolean(secretKey && siteKey),
    siteKey,
    secretKey,
  };
}

export function setTurnstileVerifierForTest(verifier: TurnstileVerifier | null): void {
  testVerifierOverride = verifier;
}

export async function verifyTurnstileToken(
  token: string,
  remoteIp: string,
  fetchImpl: typeof fetch = fetch,
): Promise<boolean> {
  const cleanToken = token.trim();
  if (!cleanToken) return false;

  if (testVerifierOverride) {
    return testVerifierOverride(cleanToken, remoteIp);
  }

  const { enabled, secretKey } = getTurnstileConfig();
  if (!enabled) return true;

  try {
    const body = new URLSearchParams({
      secret: secretKey,
      response: cleanToken,
      ...(remoteIp && remoteIp !== 'unknown' ? { remoteip: remoteIp } : {}),
    });

    const res = await fetchImpl(
      'https://challenges.cloudflare.com/turnstile/v0/siteverify',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body,
        signal: AbortSignal.timeout(5000),
      },
    );
    if (!res.ok) return false;
    const data = (await res.json()) as { success?: boolean };
    return data.success === true;
  } catch {
    return false;
  }
}
