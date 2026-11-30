import { describe, expect, it } from 'vitest';
import { formatAddress, parseSingleLineAddress } from '../services/distance.js';

describe('Server single-line address parser and formatter', () => {
  it('parses standard, comma-less, PLZ-first, and landmark strings cleanly', () => {
    expect(parseSingleLineAddress('Ob. Bachstraße 14, 94315 Straubing')).toEqual({
      street: 'Ob. Bachstraße 14',
      postalCode: '94315',
      city: 'Straubing',
    });
    expect(parseSingleLineAddress('Ob. Bachstraße 14 94315 Straubing')).toEqual({
      street: 'Ob. Bachstraße 14',
      postalCode: '94315',
      city: 'Straubing',
    });
    expect(
      parseSingleLineAddress('Theresienplatz 1, 94315, Straubing, Germany'),
    ).toEqual({
      street: 'Theresienplatz 1',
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
    expect(parseSingleLineAddress('Berufsschule Straubing')).toEqual({
      street: 'Berufsschule Straubing',
      postalCode: '',
      city: '',
    });
  });

  it('round-trips via formatAddress without stray commas', () => {
    const samples = [
      { street: 'Öblinger Str. 8', postalCode: '94315', city: 'Straubing' },
      { street: '', postalCode: '94315', city: 'Straubing' },
      { street: 'Lenaustraße 11', postalCode: '', city: 'Straubing' },
      { street: 'Bahnhof Straubing', postalCode: '', city: '' },
    ];
    for (const s of samples) {
      expect(parseSingleLineAddress(formatAddress(s))).toEqual(s);
    }
  });
});
