import { Algorithm, hash as argon2Hash, verify as argon2Verify } from '@node-rs/argon2';
import {
  createCipheriv,
  createDecipheriv,
  createHash,
  createHmac,
  randomBytes,
  randomInt,
  scryptSync,
  timingSafeEqual,
} from 'node:crypto';
import type { UserRole } from '../types.js';
import { ALL_USER_ROLES } from './roles.js';

export interface JwtPayload {
  sub: string;
  role: UserRole;
  instructorId: string | null;
  schoolId?: string | null;
  iat: number;
  exp: number;
}

const ARGON2_OPTIONS = {
  algorithm: Algorithm.Argon2id,
  memoryCost: 19456, // 19 MiB (OWASP minimum recommended for low-RAM containers)
  timeCost: 2,
  parallelism: 1,
  outputLen: 32,
} as const;

export const DEFAULT_ACCESS_TOKEN_TTL_SECONDS = 15 * 60; // 15 minutes
export const REFRESH_TOKEN_TTL_DAYS = 14;
export const INVITE_TOKEN_TTL_DAYS = 7;

let dummyHashPromise: Promise<string> | null = null;

export function getAccessTokenTtlSeconds(): number {
  const raw = Number(process.env.ACCESS_TOKEN_TTL_SECONDS);
  if (Number.isFinite(raw) && raw >= 60 && raw <= 86400) {
    return Math.floor(raw);
  }
  return DEFAULT_ACCESS_TOKEN_TTL_SECONDS;
}

function getJwtSecret(): string {
  const secret = process.env.JWT_SECRET?.trim();
  if (!secret || secret.length < 16) {
    return 'dev-insecure-fallback-secret-change-in-prod';
  }
  return secret;
}

function getLegacyJwtEncryptionKey(): Buffer {
  return createHash('sha256').update(`irp-aes-v1:${getJwtSecret()}`).digest();
}

function getEncryptionKey(): Buffer {
  const masterKey = process.env.SETTINGS_MASTER_KEY?.trim();
  const secretSource = masterKey && masterKey.length >= 16 ? masterKey : getJwtSecret();
  return createHash('sha256').update(`irp-aes-v1:${secretSource}`).digest();
}

export async function hashPassword(password: string): Promise<string> {
  return argon2Hash(password, ARGON2_OPTIONS);
}

export function isLegacyPasswordHash(storedHash: string): boolean {
  return !storedHash.startsWith('$argon2id$');
}

export async function verifyPassword(password: string, storedHash: string): Promise<boolean> {
  if (!storedHash || typeof password !== 'string') {
    return false;
  }

  if (storedHash.startsWith('$argon2')) {
    try {
      return await argon2Verify(storedHash, password);
    } catch {
      return false;
    }
  }

  const parts = storedHash.split(':');
  if (parts.length !== 3 || parts[0] !== 'scrypt') {
    return false;
  }
  const [, salt, hexDigest] = parts;
  if (!salt || !hexDigest) {
    return false;
  }
  try {
    const expected = Buffer.from(hexDigest, 'hex');
    const actual = scryptSync(password, salt, expected.length);
    if (actual.length !== expected.length) {
      return false;
    }
    return timingSafeEqual(actual, expected);
  } catch {
    return false;
  }
}

export async function getDummyPasswordHash(): Promise<string> {
  if (!dummyHashPromise) {
    dummyHashPromise = hashPassword('dummy-constant-time-verification-secret');
  }
  return dummyHashPromise;
}

export function generateNumericVerificationCode(digits = 6): string {
  const max = 10 ** digits;
  return String(randomInt(0, max)).padStart(digits, '0');
}

export function hashVerificationCode(userId: string, code: string): string {
  return hashOpaqueToken(`verify-code:${userId}:${code.trim()}`);
}

export function timingSafeHexEqual(a: string, b: string): boolean {
  if (!a || !b || a.length !== b.length) return false;
  try {
    const bufA = Buffer.from(a, 'hex');
    const bufB = Buffer.from(b, 'hex');
    if (bufA.length === 0 || bufA.length !== bufB.length) return false;
    return timingSafeEqual(bufA, bufB);
  } catch {
    return false;
  }
}

export function generateOpaqueToken(bytes = 32): string {
  return randomBytes(bytes).toString('base64url');
}

export function hashOpaqueToken(rawToken: string): string {
  return createHash('sha256').update(rawToken).digest('hex');
}

export function hashEmailForAudit(email: string): string {
  return createHmac('sha256', getJwtSecret())
    .update(`email-audit:${email.trim().toLowerCase()}`)
    .digest('hex')
    .slice(0, 24);
}

export function hashIpForConsent(ip: string): string {
  return createHmac('sha256', getJwtSecret())
    .update(`consent-ip:${ip.trim() || 'unknown'}`)
    .digest('hex')
    .slice(0, 32);
}

function toBase64Url(input: Buffer | string): string {
  const buf = typeof input === 'string' ? Buffer.from(input, 'utf8') : input;
  return buf.toString('base64url');
}

function fromBase64Url(input: string): string {
  return Buffer.from(input, 'base64url').toString('utf8');
}

export function signJwt(
  claims: {
    sub: string;
    role: UserRole;
    instructorId: string | null;
    schoolId?: string | null;
  },
  ttlSeconds = getAccessTokenTtlSeconds(),
): string {
  const now = Math.floor(Date.now() / 1000);
  const payload: JwtPayload = {
    sub: claims.sub,
    role: claims.role,
    instructorId: claims.instructorId,
    ...(claims.schoolId !== undefined ? { schoolId: claims.schoolId } : {}),
    iat: now,
    exp: now + ttlSeconds,
  };
  const headerPart = toBase64Url(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const payloadPart = toBase64Url(JSON.stringify(payload));
  const signingInput = `${headerPart}.${payloadPart}`;
  const sig = toBase64Url(
    createHmac('sha256', getJwtSecret()).update(signingInput).digest(),
  );
  return `${signingInput}.${sig}`;
}

export function verifyJwt(token: string): JwtPayload | null {
  const parts = token.split('.');
  if (parts.length !== 3) {
    return null;
  }
  const [headerPart, payloadPart, sigPart] = parts;
  const signingInput = `${headerPart}.${payloadPart}`;
  const expectedSig = toBase64Url(
    createHmac('sha256', getJwtSecret()).update(signingInput).digest(),
  );
  const expectedBuf = Buffer.from(expectedSig, 'utf8');
  const actualBuf = Buffer.from(sigPart, 'utf8');
  if (expectedBuf.length !== actualBuf.length || !timingSafeEqual(expectedBuf, actualBuf)) {
    return null;
  }

  try {
    const parsed = JSON.parse(fromBase64Url(payloadPart)) as Partial<JwtPayload>;
    if (
      typeof parsed.sub !== 'string' ||
      !parsed.role ||
      !ALL_USER_ROLES.includes(parsed.role) ||
      typeof parsed.exp !== 'number'
    ) {
      return null;
    }
    const now = Math.floor(Date.now() / 1000);
    if (parsed.exp <= now) {
      return null;
    }
    return {
      sub: parsed.sub,
      role: parsed.role,
      instructorId: typeof parsed.instructorId === 'string' ? parsed.instructorId : null,
      schoolId: typeof parsed.schoolId === 'string' ? parsed.schoolId : null,
      iat: typeof parsed.iat === 'number' ? parsed.iat : 0,
      exp: parsed.exp,
    };
  } catch {
    return null;
  }
}

export function encryptSecret(plaintext: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', getEncryptionKey(), iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `enc:v1:${iv.toString('hex')}:${tag.toString('hex')}:${encrypted.toString('hex')}`;
}

function decryptWithKey(
  ivHex: string,
  tagHex: string,
  dataHex: string,
  key: Buffer,
): string {
  const decipher = createDecipheriv(
    'aes-256-gcm',
    key,
    Buffer.from(ivHex, 'hex'),
  );
  decipher.setAuthTag(Buffer.from(tagHex, 'hex'));
  const decrypted = Buffer.concat([
    decipher.update(Buffer.from(dataHex, 'hex')),
    decipher.final(),
  ]);
  return decrypted.toString('utf8');
}

export function decryptSecret(ciphertext: string): string {
  const parts = ciphertext.split(':');
  if (parts.length !== 5 || parts[0] !== 'enc' || parts[1] !== 'v1') {
    throw new Error('Ungültiges Geheimnis-Format');
  }
  const [, , ivHex, tagHex, dataHex] = parts;
  const primaryKey = getEncryptionKey();
  try {
    return decryptWithKey(ivHex, tagHex, dataHex, primaryKey);
  } catch (err) {
    const legacyKey = getLegacyJwtEncryptionKey();
    if (!legacyKey.equals(primaryKey)) {
      return decryptWithKey(ivHex, tagHex, dataHex, legacyKey);
    }
    throw err;
  }
}

export function maskApiKey(key: string): string {
  const trimmed = key.trim();
  if (!trimmed) return '';
  if (trimmed.length <= 10) {
    return '••••';
  }
  return `${trimmed.slice(0, 9)}••••${trimmed.slice(-4)}`;
}

export function generateSecurePassword(length = 18): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789!@#%';
  const bytes = randomBytes(length);
  let out = '';
  for (let i = 0; i < length; i += 1) {
    out += alphabet[bytes[i] % alphabet.length];
  }
  return out;
}

export interface ReminderUnsubscribePayload {
  sub: string;
  scope: 'reminder_unsubscribe';
  iat: number;
  exp: number;
}

export function signReminderUnsubscribeToken(
  studentId: string,
  ttlSeconds = 365 * 24 * 60 * 60,
): string {
  const now = Math.floor(Date.now() / 1000);
  const payload: ReminderUnsubscribePayload = {
    sub: studentId,
    scope: 'reminder_unsubscribe',
    iat: now,
    exp: now + ttlSeconds,
  };
  const payloadPart = toBase64Url(JSON.stringify(payload));
  const sig = toBase64Url(
    createHmac('sha256', getJwtSecret())
      .update(`reminder-unsub-v1:${payloadPart}`)
      .digest(),
  );
  return `ru1.${payloadPart}.${sig}`;
}

export function verifyReminderUnsubscribeToken(token: string): string | null {
  const trimmed = token.trim();
  const parts = trimmed.split('.');
  if (parts.length !== 3 || parts[0] !== 'ru1') {
    return null;
  }
  const [, payloadPart, sigPart] = parts;
  const expectedSig = toBase64Url(
    createHmac('sha256', getJwtSecret())
      .update(`reminder-unsub-v1:${payloadPart}`)
      .digest(),
  );
  const expectedBuf = Buffer.from(expectedSig, 'utf8');
  const actualBuf = Buffer.from(sigPart, 'utf8');
  if (expectedBuf.length !== actualBuf.length || !timingSafeEqual(expectedBuf, actualBuf)) {
    return null;
  }
  try {
    const parsed = JSON.parse(fromBase64Url(payloadPart)) as Partial<ReminderUnsubscribePayload>;
    const now = Math.floor(Date.now() / 1000);
    if (
      parsed.scope !== 'reminder_unsubscribe' ||
      typeof parsed.sub !== 'string' ||
      !parsed.sub ||
      typeof parsed.exp !== 'number' ||
      parsed.exp <= now
    ) {
      return null;
    }
    return parsed.sub;
  } catch {
    return null;
  }
}

export interface ShortNoticeOfferTokenPayload {
  scope: 'short_notice_offer';
  schoolId: string;
  instructorId: string;
  studentId: string;
  date: string;
  startTime: string;
  endTime: string;
  durationMin: number;
  vehicleId: string | null;
  secondaryVehicleId: string | null;
  category: string;
  lessonTopic: string | null;
  pickupType: string;
  pickupLabel: string;
  pickupAddress: string;
  pickupLat: number | null;
  pickupLng: number | null;
  filledCancelledRideId: string | null;
  iat: number;
  exp: number;
}

export function signShortNoticeOfferToken(
  data: Omit<ShortNoticeOfferTokenPayload, 'scope' | 'iat' | 'exp'>,
  ttlSeconds = 24 * 60 * 60,
): string {
  const now = Math.floor(Date.now() / 1000);
  const payload: ShortNoticeOfferTokenPayload = {
    ...data,
    scope: 'short_notice_offer',
    iat: now,
    exp: now + ttlSeconds,
  };
  const payloadPart = toBase64Url(JSON.stringify(payload));
  const sig = toBase64Url(
    createHmac('sha256', getJwtSecret())
      .update(`short-notice-offer-v1:${payloadPart}`)
      .digest(),
  );
  return `sno1.${payloadPart}.${sig}`;
}

export function verifyShortNoticeOfferToken(token: string): ShortNoticeOfferTokenPayload | null {
  const trimmed = token.trim();
  const parts = trimmed.split('.');
  if (parts.length !== 3 || parts[0] !== 'sno1') {
    return null;
  }
  const [, payloadPart, sigPart] = parts;
  const expectedSig = toBase64Url(
    createHmac('sha256', getJwtSecret())
      .update(`short-notice-offer-v1:${payloadPart}`)
      .digest(),
  );
  const expectedBuf = Buffer.from(expectedSig, 'utf8');
  const actualBuf = Buffer.from(sigPart, 'utf8');
  if (expectedBuf.length !== actualBuf.length || !timingSafeEqual(expectedBuf, actualBuf)) {
    return null;
  }
  try {
    const parsed = JSON.parse(fromBase64Url(payloadPart)) as Partial<ShortNoticeOfferTokenPayload>;
    const now = Math.floor(Date.now() / 1000);
    if (
      parsed.scope !== 'short_notice_offer' ||
      typeof parsed.schoolId !== 'string' ||
      typeof parsed.instructorId !== 'string' ||
      typeof parsed.studentId !== 'string' ||
      typeof parsed.date !== 'string' ||
      typeof parsed.startTime !== 'string' ||
      typeof parsed.endTime !== 'string' ||
      typeof parsed.exp !== 'number' ||
      parsed.exp <= now
    ) {
      return null;
    }
    return parsed as ShortNoticeOfferTokenPayload;
  } catch {
    return null;
  }
}
