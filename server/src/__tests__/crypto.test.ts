import { randomBytes, scryptSync } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  decryptSecret,
  encryptSecret,
  generateOpaqueToken,
  getAccessTokenTtlSeconds,
  hashEmailForAudit,
  hashOpaqueToken,
  hashPassword,
  isLegacyPasswordHash,
  maskApiKey,
  signJwt,
  verifyJwt,
  verifyPassword,
} from '../services/crypto.js';
import { validatePasswordPolicy } from '../services/passwordPolicy.js';

describe('crypto, Argon2id & password policy helpers', () => {
  it('hashes with Argon2id and stays backward-compatible with legacy scrypt hashes', async () => {
    const hash = await hashPassword('SicherTest!2026');
    expect(hash.startsWith('$argon2id$')).toBe(true);
    expect(isLegacyPasswordHash(hash)).toBe(false);
    expect(await verifyPassword('SicherTest!2026', hash)).toBe(true);
    expect(await verifyPassword('Falsch123!', hash)).toBe(false);

    // Legacy scrypt format check
    const salt = randomBytes(16).toString('hex');
    const derived = scryptSync('AltPasswort!99', salt, 64).toString('hex');
    const legacyHash = `scrypt:${salt}:${derived}`;
    expect(isLegacyPasswordHash(legacyHash)).toBe(true);
    expect(await verifyPassword('AltPasswort!99', legacyHash)).toBe(true);
    expect(await verifyPassword('Falsch', legacyHash)).toBe(false);
  });

  it('signs and verifies short-lived 15-min HS256 JWTs and hashes opaque tokens cleanly', () => {
    expect(getAccessTokenTtlSeconds()).toBe(900);
    const token = signJwt({
      sub: '00000000-0000-0000-0000-000000000001',
      role: 'instructor',
      instructorId: null,
    });
    const decoded = verifyJwt(token);
    expect(decoded).not.toBeNull();
    expect(decoded?.role).toBe('instructor');
    expect(decoded?.sub).toBe('00000000-0000-0000-0000-000000000001');
    expect((decoded?.exp ?? 0) - (decoded?.iat ?? 0)).toBe(900);

    const tampered = `${token.slice(0, -1)}${token.endsWith('a') ? 'b' : 'a'}`;
    expect(verifyJwt(tampered)).toBeNull();

    const expired = signJwt(
      { sub: '00000000-0000-0000-0000-000000000001', role: 'admin', instructorId: null },
      -10,
    );
    expect(verifyJwt(expired)).toBeNull();

    const rawOpaque = generateOpaqueToken(32);
    expect(rawOpaque.length).toBeGreaterThanOrEqual(40);
    expect(hashOpaqueToken(rawOpaque)).toHaveLength(64);
    expect(hashOpaqueToken(rawOpaque)).toBe(hashOpaqueToken(rawOpaque));
    expect(hashEmailForAudit('Max@Beispiel.de')).toBe(hashEmailForAudit(' max@beispiel.de '));
  });

  it('enforces 10-128 char non-trivial password policy', () => {
    expect(validatePasswordPolicy('Kurz123').valid).toBe(false);
    expect(validatePasswordPolicy('A'.repeat(129)).valid).toBe(false);
    expect(
      validatePasswordPolicy('max.mustermann@fahrschule.de', {
        email: 'max.mustermann@fahrschule.de',
      }).valid,
    ).toBe(false);
    expect(
      validatePasswordPolicy('MeinPasswortMaxMustermann!', {
        email: 'kontakt@example.de',
        fullName: 'Max Mustermann',
      }).valid,
    ).toBe(false);
    expect(validatePasswordPolicy('Fahrschule123').valid).toBe(false);
    expect(validatePasswordPolicy('1234567890').valid).toBe(false);
    expect(
      validatePasswordPolicy('KlaresBerg!2026Sicher', {
        email: 'max@fahrschule.de',
        fullName: 'Max Mustermann',
      }).valid,
    ).toBe(true);
  });

  it('encrypts and decrypts secrets with AES-256-GCM and masks API keys safely', () => {
    const cipher = encryptSecret('sk-or-v1-secret-test-key-9876');
    expect(cipher.startsWith('enc:v1:')).toBe(true);
    expect(decryptSecret(cipher)).toBe('sk-or-v1-secret-test-key-9876');
    expect(maskApiKey('sk-or-v1-secret-test-key-9876')).toBe('sk-or-v1-••••9876');
  });
});
