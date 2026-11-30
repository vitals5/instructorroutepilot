export const DISPOSABLE_EMAIL_DOMAINS = new Set<string>([
  '10minmail.com',
  '10minutemail.com',
  '10minutemail.net',
  '10minutemail.org',
  '20minutemail.com',
  'burnermail.io',
  'byom.de',
  'crazymailing.com',
  'discard.email',
  'discardmail.com',
  'discardmail.de',
  'disposable-mail.com',
  'dispostable.com',
  'dropmail.me',
  'emailondeck.com',
  'fakeinbox.com',
  'fakemail.net',
  'getairmail.com',
  'getnada.com',
  'grr.la',
  'guerrillamail.biz',
  'guerrillamail.com',
  'guerrillamail.de',
  'guerrillamail.info',
  'guerrillamail.net',
  'guerrillamail.org',
  'harakirimail.com',
  'inboxkitten.com',
  'instant-mail.de',
  'jetable.org',
  'koszmail.pl',
  'mailcatch.com',
  'maildrop.cc',
  'mailexpire.com',
  'mailinator.com',
  'mailinator.net',
  'mailinator2.com',
  'mailnesia.com',
  'mailsac.com',
  'mailtemp.info',
  'mintemail.com',
  'mohmal.com',
  'my10minutemail.com',
  'mytemp.email',
  'nada.email',
  'nowmymail.com',
  'pokemail.net',
  'proton-temp.com',
  'sharklasers.com',
  'shitmail.me',
  'spam4.me',
  'spambog.com',
  'spambog.de',
  'spambox.us',
  'spamex.com',
  'spamgourmet.com',
  'spamhole.com',
  'temp-mail.com',
  'temp-mail.de',
  'temp-mail.io',
  'temp-mail.org',
  'tempail.com',
  'tempmail.com',
  'tempmail.de',
  'tempmail.net',
  'tempmail.plus',
  'tempmailo.com',
  'tempomail.fr',
  'throwawayemailaddress.com',
  'throwawaymail.com',
  'tmpmail.net',
  'tmpmail.org',
  'trash-mail.at',
  'trash-mail.com',
  'trash-mail.de',
  'trashmail.at',
  'trashmail.com',
  'trashmail.de',
  'trashmail.net',
  'trashmail.org',
  'wegwerfadresse.de',
  'wegwerfemail.com',
  'wegwerfemail.de',
  'wegwerfmail.de',
  'wegwerfmail.net',
  'wegwerfmail.org',
  'yopmail.com',
  'yopmail.fr',
  'yopmail.net',
]);

export function parseAllowedDomains(raw: string | undefined | null): string[] {
  if (!raw || typeof raw !== 'string') return [];
  const items = raw
    .split(/[\s,;]+/)
    .map((s) => s.trim().toLowerCase().replace(/^@+/, ''))
    .filter((s) => s.length >= 3 && s.includes('.') && !/[\s@<>]/.test(s));
  return Array.from(new Set(items));
}

function domainMatches(domain: string, candidate: string): boolean {
  return domain === candidate || domain.endsWith(`.${candidate}`);
}

export type EmailPolicyResult =
  | { ok: true; domain: string }
  | {
      ok: false;
      errorCode:
        | 'INVALID_EMAIL'
        | 'DISPOSABLE_EMAIL_NOT_ALLOWED'
        | 'EMAIL_DOMAIN_NOT_ALLOWED';
      message: string;
    };

export function validateEmailDomainPolicy(
  normalizedEmail: string,
  options: {
    blockDisposable: boolean;
    allowedDomainsRaw?: string | null;
  },
): EmailPolicyResult {
  const email = normalizedEmail.trim().toLowerCase();
  const atIdx = email.lastIndexOf('@');
  if (atIdx <= 0 || atIdx === email.length - 1) {
    return {
      ok: false,
      errorCode: 'INVALID_EMAIL',
      message: 'Bitte eine gültige E-Mail-Adresse eingeben.',
    };
  }

  const localPart = email.slice(0, atIdx);
  const domain = email.slice(atIdx + 1);
  if (
    !localPart ||
    localPart.length > 64 ||
    domain.length > 253 ||
    !domain.includes('.') ||
    domain.startsWith('.') ||
    domain.endsWith('.') ||
    domain.includes('..') ||
    /[\s<>()[\],;:\\"]/.test(email)
  ) {
    return {
      ok: false,
      errorCode: 'INVALID_EMAIL',
      message: 'Bitte eine gültige E-Mail-Adresse eingeben.',
    };
  }

  if (options.blockDisposable) {
    for (const bad of DISPOSABLE_EMAIL_DOMAINS) {
      if (domainMatches(domain, bad)) {
        return {
          ok: false,
          errorCode: 'DISPOSABLE_EMAIL_NOT_ALLOWED',
          message:
            'Wegwerf-E-Mail-Adressen sind für die Fahrlehrer-Registrierung nicht zugelassen.',
        };
      }
    }
  }

  const allowedList = parseAllowedDomains(options.allowedDomainsRaw);
  if (allowedList.length > 0) {
    const matched = allowedList.some((allowed) => domainMatches(domain, allowed));
    if (!matched) {
      return {
        ok: false,
        errorCode: 'EMAIL_DOMAIN_NOT_ALLOWED',
        message:
          'Diese E-Mail-Domain ist aktuell nicht für die Registrierung freigeschaltet.',
      };
    }
  }

  return { ok: true, domain };
}
