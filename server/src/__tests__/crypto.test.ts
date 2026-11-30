import { describe, expect, it } from 'vitest';
import {
  decryptSecret,
  encryptSecret,
  hashPassword,
  maskApiKey,
  signJwt,
  verifyJwt,
  verifyPassword,
} from '../services/crypto.js';

describe('crypto & token helpers', () => {
  it('hashes and verifies scrypt passwords', () => {
    const hash = hashPassword('SicherTest!2026');
    expect(hash.startsWith('scrypt:')).toBe(true);
    expect(verifyPassword('SicherTest!2026', hash)).toBe(true);
    expect(verifyPassword('Falsch123', hash)).toBe(false);
  });

  it('signs and verifies HS256 JWT tokens and rejects tampering or expiry', () => {
    const token = signJwt({
      sub: '00000000-0000-0000-0000-000000000001',
      role: 'instructor',
      instructorId: null,
    });
    const decoded = verifyJwt(token);
    expect(decoded).not.toBeNull();
    expect(decoded?.role).toBe('instructor');
    expect(decoded?.sub).toBe('00000000-0000-0000-0000-000000000001');

    const tampered = `${token.slice(0, -1)}${token.endsWith('a') ? 'b' : 'a'}`;
    expect(verifyJwt(tampered)).toBeNull();

    const expired = signJwt(
      { sub: '00000000-0000-0000-0000-000000000001', role: 'admin', instructorId: null },
      -10,
    );
    expect(verifyJwt(expired)).toBeNull();
  });

  it('encrypts and decrypts secrets with AES-256-GCM and masks API keys safely', () => {
    const cipher = encryptSecret('sk-or-v1-secret-test-key-9876');
    expect(cipher.startsWith('enc:v1:')).toBe(true);
    expect(decryptSecret(cipher)).toBe('sk-or-v1-secret-test-key-9876');
    expect(maskApiKey('sk-or-v1-secret-test-key-9876')).toBe('sk-or-v1-••••9876');
  });
});
