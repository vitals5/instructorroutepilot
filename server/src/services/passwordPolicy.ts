export const MIN_PASSWORD_LENGTH = 10;
export const MAX_PASSWORD_LENGTH = 128;

const COMMON_TRIVIAL_PASSWORDS = new Set([
  'password123',
  'password1234',
  'passwort123',
  'passwort1234',
  'fahrschule',
  'fahrschule1',
  'fahrschule123',
  'instructor',
  'instructor1',
  'instructor123',
  'routepilot',
  'routepilot1',
  'instructorroutepilot',
  'fahrschulenroutepilot',
  'admin12345',
  'admin123456',
  'administrator',
  'test123456',
  'testpasswort',
  'abcdef1234',
  '1234567890',
  '0123456789',
  '9876543210',
  '1111111111',
  '0000000000',
  'qwertzuiop',
  'qwertyuiop',
  'willkommen',
  'willkommen1',
  'hallo12345',
  'mustermann',
]);

const SEQUENCES = [
  '01234567890123456789',
  '98765432109876543210',
  'abcdefghijklmnopqrstuvwxyz',
  'zyxwvutsrqponmlkjihgfedcba',
  'qwertzuiopasdfghjklyxcvbnm',
  'qwertyuiopasdfghjklzxcvbnm',
];

export interface PasswordPolicyResult {
  valid: boolean;
  reason?: string;
}

export function validatePasswordPolicy(
  password: string,
  context?: { email?: string | null; fullName?: string | null },
): PasswordPolicyResult {
  if (typeof password !== 'string' || password.length < MIN_PASSWORD_LENGTH) {
    return {
      valid: false,
      reason: `Das Passwort muss mindestens ${MIN_PASSWORD_LENGTH} Zeichen lang sein.`,
    };
  }

  if (password.length > MAX_PASSWORD_LENGTH) {
    return {
      valid: false,
      reason: `Das Passwort darf maximal ${MAX_PASSWORD_LENGTH} Zeichen lang sein.`,
    };
  }

  const lower = password.toLowerCase();

  if (/^(.)\1+$/.test(password)) {
    return {
      valid: false,
      reason: 'Das Passwort darf nicht nur aus demselben Zeichen bestehen.',
    };
  }

  if (
    COMMON_TRIVIAL_PASSWORDS.has(lower) ||
    SEQUENCES.some((seq) => seq.includes(lower))
  ) {
    return {
      valid: false,
      reason: 'Dieses Passwort ist zu einfach oder zu bekannt. Bitte wählen Sie ein stärkeres Passwort.',
    };
  }

  const cleanEmail = context?.email?.trim().toLowerCase();
  if (cleanEmail) {
    if (lower === cleanEmail || lower.includes(cleanEmail)) {
      return {
        valid: false,
        reason: 'Das Passwort darf nicht Ihrer E-Mail-Adresse entsprechen oder diese enthalten.',
      };
    }
    const localPart = cleanEmail.split('@')[0] ?? '';
    if (localPart.length >= 4 && lower.includes(localPart)) {
      return {
        valid: false,
        reason: 'Das Passwort darf keinen Teil Ihrer E-Mail-Adresse enthalten.',
      };
    }
  }

  const cleanName = context?.fullName?.trim().toLowerCase();
  if (cleanName) {
    const parts = cleanName.split(/\s+/).filter((p) => p.length >= 4);
    if (parts.some((p) => lower.includes(p))) {
      return {
        valid: false,
        reason: 'Das Passwort darf nicht Ihren Namen enthalten.',
      };
    }
  }

  return { valid: true };
}
