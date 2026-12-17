import React from 'react';
import { useI18n } from '../../store/I18nContext';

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

const BRAND_LOGO_FILES: Record<
  NonNullable<BrandLogoProps['variant']>,
  { png: string; webp?: string; width: number; height: number }
> = {
  icon: { png: 'app-icon.png', width: 512, height: 512 },
  mark: { png: 'logo-mark.png', webp: 'logo-mark.webp', width: 116, height: 116 },
  horizontal: {
    png: 'logo-horizontal.png',
    webp: 'logo-horizontal.webp',
    width: 371,
    height: 116,
  },
};

/**
 * Renders the official Fahrschulen RoutePilot icon, emblem mark, or full horizontal wordmark.
 */
export const BrandLogo: React.FC<BrandLogoProps> = ({
  className = 'h-9 w-9',
  variant = 'icon',
  alt = 'Fahrschulen RoutePilot',
}) => {
  const asset = BRAND_LOGO_FILES[variant];
  const imgElement = (
    <img
      src={brandAssetUrl(asset.png)}
      alt={alt}
      width={asset.width}
      height={asset.height}
      decoding="async"
      className={`shrink-0 object-contain select-none ${
        variant === 'icon' ? 'shadow-sm' : ''
      } ${className}`}
      draggable={false}
    />
  );

  if (!asset.webp) {
    return imgElement;
  }

  const webpSource =
    variant === 'horizontal' ? (
      <source
        srcSet={`${brandAssetUrl('logo-horizontal-1x.webp')} 186w, ${brandAssetUrl(
          'logo-horizontal-2x.webp',
        )} 282w, ${brandAssetUrl(asset.webp)} 371w`}
        sizes="141px"
        type="image/webp"
      />
    ) : (
      <source srcSet={brandAssetUrl(asset.webp)} type="image/webp" />
    );

  return (
    <picture className="inline-flex shrink-0">
      {webpSource}
      {imgElement}
    </picture>
  );
};

export interface BrandBannerProps {
  className?: string;
}

/**
 * Renders the wide Fahrschulen RoutePilot landing banner image.
 */
export const BrandBanner: React.FC<BrandBannerProps> = ({ className = '' }) => {
  const { tr } = useI18n();
  return (
    <div
      className={`overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-md ${className}`}
    >
      <picture>
        <source srcSet={brandAssetUrl('landing-banner.webp')} type="image/webp" />
        <img
          src={brandAssetUrl('landing-banner.png')}
          alt={tr('Fahrschulen RoutePilot — KI-Fahrtenplanung für Fahrschulen')}
          width={544}
          height={217}
          loading="eager"
          fetchPriority="high"
          decoding="async"
          className="block h-auto w-full object-contain select-none"
          draggable={false}
        />
      </picture>
    </div>
  );
};

export type BrandBenefitVariant =
  | 'ki-planung'
  | 'fahrzeugsharing'
  | 'fahrlehrer-entlastung';

const BENEFIT_META: Record<
  BrandBenefitVariant,
  { file: string; webp: string; alt: string; width: number; height: number }
> = {
  'ki-planung': {
    file: 'badge-ki-planung.png',
    webp: 'badge-ki-planung.webp',
    alt: 'KI-Planung — Intelligente Routen- und Zeitoptimierung',
    width: 164,
    height: 164,
  },
  fahrzeugsharing: {
    file: 'badge-fahrzeugsharing.png',
    webp: 'badge-fahrzeugsharing.webp',
    alt: 'Fahrzeugsharing — Gemeinsamer Fuhrpark ohne Doppelbelegung',
    width: 164,
    height: 164,
  },
  'fahrlehrer-entlastung': {
    file: 'badge-fahrlehrer-entlastung.png',
    webp: 'badge-fahrlehrer-entlastung.webp',
    alt: 'Fahrlehrer-Entlastung — Weniger Büroarbeit durch Automatisierung',
    width: 164,
    height: 164,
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
    <picture className="inline-flex shrink-0">
      <source srcSet={brandAssetUrl(meta.webp)} type="image/webp" />
      <img
        src={brandAssetUrl(meta.file)}
        alt={meta.alt}
        width={meta.width}
        height={meta.height}
        loading="lazy"
        decoding="async"
        className={`shrink-0 object-contain select-none ${className}`}
        draggable={false}
      />
    </picture>
  );
};
