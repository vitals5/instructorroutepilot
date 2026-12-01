import React from 'react';

export function brandAssetUrl(filename: string): string {
  const base = (import.meta.env?.BASE_URL ?? './').trim() || './';
  const normalizedBase = base.endsWith('/') ? base : `${base}/`;
  return `${normalizedBase}brands/${filename}`;
}

export interface BrandLogoProps {
  className?: string;
  variant?: 'icon' | 'mark' | 'horizontal';
  alt?: string;
}

const BRAND_LOGO_FILES: Record<NonNullable<BrandLogoProps['variant']>, string> = {
  icon: 'app-icon.png',
  mark: 'logo-mark.png',
  horizontal: 'logo-horizontal.png',
};

/**
 * Renders the official Fahrschulen RoutePilot icon, emblem mark, or full horizontal wordmark.
 */
export const BrandLogo: React.FC<BrandLogoProps> = ({
  className = 'h-9 w-9',
  variant = 'icon',
  alt = 'Fahrschulen RoutePilot',
}) => {
  return (
    <img
      src={brandAssetUrl(BRAND_LOGO_FILES[variant])}
      alt={alt}
      className={`shrink-0 object-contain select-none ${
        variant === 'icon' ? 'shadow-sm' : ''
      } ${className}`}
      draggable={false}
    />
  );
};

export interface BrandBannerProps {
  className?: string;
}

/**
 * Renders the wide Fahrschulen RoutePilot landing banner image.
 */
export const BrandBanner: React.FC<BrandBannerProps> = ({ className = '' }) => {
  return (
    <div
      className={`overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-md ${className}`}
    >
      <img
        src={brandAssetUrl('landing-banner.png')}
        alt="Fahrschulen RoutePilot — KI-Fahrtenplanung für Fahrschulen"
        className="block h-auto w-full object-contain select-none"
        draggable={false}
      />
    </div>
  );
};

export type BrandBenefitVariant =
  | 'ki-planung'
  | 'fahrzeugsharing'
  | 'fahrlehrer-entlastung';

const BENEFIT_META: Record<
  BrandBenefitVariant,
  { file: string; alt: string }
> = {
  'ki-planung': {
    file: 'badge-ki-planung.png',
    alt: 'KI-Planung — Intelligente Routen- und Zeitoptimierung',
  },
  fahrzeugsharing: {
    file: 'badge-fahrzeugsharing.png',
    alt: 'Fahrzeugsharing — Gemeinsamer Fuhrpark ohne Doppelbelegung',
  },
  'fahrlehrer-entlastung': {
    file: 'badge-fahrlehrer-entlastung.png',
    alt: 'Fahrlehrer-Entlastung — Weniger Büroarbeit durch Automatisierung',
  },
};

export const BRAND_BENEFIT_ITEMS: ReadonlyArray<{
  variant: BrandBenefitVariant;
  title: string;
  description: string;
}> = [
  {
    variant: 'ki-planung',
    title: 'KI-Planung',
    description:
      'Optimierte Tages- & Wochenrouten mit Sonderfahrten- und B197-Logik.',
  },
  {
    variant: 'fahrzeugsharing',
    title: 'Fahrzeugsharing',
    description:
      'Gemeinsamer Fuhrpark über alle Fahrlehrer ohne Doppelbelegungen.',
  },
  {
    variant: 'fahrlehrer-entlastung',
    title: 'Fahrlehrer-Entlastung',
    description:
      'Zentrale Disposition, Erinnerungsmails (.ics) & weniger Büroaufwand.',
  },
];

export interface BrandBenefitBadgeProps {
  variant: BrandBenefitVariant;
  className?: string;
}

/**
 * Renders one of the circular Fahrschulen RoutePilot benefit badges.
 */
export const BrandBenefitBadge: React.FC<BrandBenefitBadgeProps> = ({
  variant,
  className = 'h-12 w-12',
}) => {
  const meta = BENEFIT_META[variant];
  return (
    <img
      src={brandAssetUrl(meta.file)}
      alt={meta.alt}
      className={`shrink-0 object-contain select-none ${className}`}
      draggable={false}
    />
  );
};
