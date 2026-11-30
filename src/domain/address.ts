export const SINGLE_LINE_ADDRESS_PLACEHOLDER = 'Straße Hausnummer, PLZ Ort';

export function formatSingleLineAddress(addr: {
  street: string;
  postalCode: string;
  city: string;
}): string {
  const cityLine = [addr.postalCode.trim(), addr.city.trim()]
    .filter(Boolean)
    .join(' ');
  return [addr.street.trim(), cityLine].filter(Boolean).join(', ');
}

export function parseSingleLineAddress(raw: string): {
  street: string;
  postalCode: string;
  city: string;
} {
  const cleaned = raw
    .trim()
    .replace(/[\s,]+(deutschland|germany)\s*$/i, '')
    .replace(/\s+/g, ' ')
    .trim();

  if (!cleaned) {
    return { street: '', postalCode: '', city: '' };
  }

  const plzMatch = /(?:^|[\s,])(\d{5})(?=$|[\s,])/.exec(cleaned);
  if (plzMatch && typeof plzMatch.index === 'number') {
    const digits = plzMatch[1];
    const plzOffset = plzMatch.index + plzMatch[0].indexOf(digits);
    const before = cleaned
      .slice(0, plzOffset)
      .replace(/[\s,]+$/g, '')
      .trim();
    const after = cleaned
      .slice(plzOffset + digits.length)
      .replace(/^[\s,]+/g, '')
      .trim();

    if (before) {
      return {
        street: before,
        postalCode: digits,
        city: after,
      };
    }

    if (after.includes(',')) {
      const parts = after
        .split(',')
        .map((p) => p.trim())
        .filter(Boolean);
      return {
        street: parts.slice(1).join(', '),
        postalCode: digits,
        city: parts[0] ?? '',
      };
    }

    return {
      street: '',
      postalCode: digits,
      city: after,
    };
  }

  if (cleaned.includes(',')) {
    const idx = cleaned.lastIndexOf(',');
    return {
      street: cleaned
        .slice(0, idx)
        .replace(/[\s,]+$/g, '')
        .trim(),
      postalCode: '',
      city: cleaned
        .slice(idx + 1)
        .replace(/^[\s,]+/g, '')
        .trim(),
    };
  }

  return {
    street: cleaned,
    postalCode: '',
    city: '',
  };
}
