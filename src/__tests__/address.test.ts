import { describe, expect, it } from 'vitest';
import {
  formatSingleLineAddress,
  parseSingleLineAddress,
} from '../domain/address';

describe('Single-line German address parsing and formatting', () => {
  it('parses standard format with comma before PLZ and city', () => {
    expect(parseSingleLineAddress('Ob. Bachstraße 14, 94315 Straubing')).toEqual({
      street: 'Ob. Bachstraße 14',
      postalCode: '94315',
      city: 'Straubing',
    });
  });

  it('parses format without comma, with extra comma after PLZ, or trailing Deutschland', () => {
    expect(parseSingleLineAddress('Ob. Bachstraße 14 94315 Straubing')).toEqual({
      street: 'Ob. Bachstraße 14',
      postalCode: '94315',
      city: 'Straubing',
    });
    expect(
      parseSingleLineAddress('Theresienplatz 1, 94315, Straubing, Deutschland'),
    ).toEqual({
      street: 'Theresienplatz 1',
      postalCode: '94315',
      city: 'Straubing',
    });
  });

  it('parses PLZ-first, street+city without PLZ, and freeform landmark names', () => {
    expect(parseSingleLineAddress('94315 Straubing')).toEqual({
      street: '',
      postalCode: '94315',
      city: 'Straubing',
    });
    expect(parseSingleLineAddress('94315 Straubing, Ob. Bachstraße 14')).toEqual({
      street: 'Ob. Bachstraße 14',
      postalCode: '94315',
      city: 'Straubing',
    });
    expect(parseSingleLineAddress('Ob. Bachstraße 14, Straubing')).toEqual({
      street: 'Ob. Bachstraße 14',
      postalCode: '',
      city: 'Straubing',
    });
    expect(parseSingleLineAddress('Bahnhof Straubing')).toEqual({
      street: 'Bahnhof Straubing',
      postalCode: '',
      city: '',
    });
  });

  it('formats cleanly without stray commas and round-trips losslessly', () => {
    const samples = [
      { street: 'Ob. Bachstraße 14', postalCode: '94315', city: 'Straubing' },
      { street: '', postalCode: '94315', city: 'Straubing' },
      { street: 'Ob. Bachstraße 14', postalCode: '', city: 'Straubing' },
      { street: 'Bahnhof Straubing', postalCode: '', city: '' },
    ];
    for (const s of samples) {
      const formatted = formatSingleLineAddress(s);
      expect(parseSingleLineAddress(formatted)).toEqual(s);
    }
    expect(
      formatSingleLineAddress({ street: '', postalCode: '', city: '' }),
    ).toBe('');
  });
});
