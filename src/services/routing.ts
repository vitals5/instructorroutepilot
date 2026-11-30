import { hasExternalMapsConsent } from '../legal/consentStorage';
import type { RoutingSettings } from '../types/api';
import { isStandaloneDisplayMode } from './pwa';

export interface LatLng {
  lat: number;
  lng: number;
}

export interface RouteSegmentResult {
  minutes: number;
  km: number;
  coordinates: Array<[number, number]>;
  source: 'osrm' | 'straight';
}

export interface GeocodeResult {
  lat: number;
  lng: number;
  displayLabel: string;
  provider: 'photon' | 'nominatim';
}

export function isElectronEnvironment(): boolean {
  return typeof window !== 'undefined' && Boolean(window.irpElectron?.isElectron);
}

export function getPlatformLabel(): string {
  if (!isElectronEnvironment()) {
    return isStandaloneDisplayMode()
      ? 'Installierte App (PWA)'
      : 'Cloud Web-App (EU)';
  }
  const p = window.irpElectron?.platform;
  if (p === 'darwin') return 'Electron Desktop (macOS)';
  if (p === 'win32') return 'Electron Desktop (Windows)';
  return 'Electron Desktop (Linux)';
}

export async function exportTextToFile(
  filename: string,
  content: string,
  mimeType = 'text/plain;charset=utf-8',
): Promise<boolean> {
  if (isElectronEnvironment() && window.irpElectron?.saveFileDialog) {
    const ext = filename.split('.').pop() || 'txt';
    const res = await window.irpElectron.saveFileDialog({
      defaultPath: filename,
      filters: [{ name: `${ext.toUpperCase()}-Datei`, extensions: [ext] }],
      content,
    });
    return !res.canceled && !res.error;
  }

  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return true;
}

export function coordKey(point: LatLng): string {
  return `${point.lat.toFixed(4)},${point.lng.toFixed(4)}`;
}

function coordPairKey(from: LatLng, to: LatLng): string {
  return `${coordKey(from)}->${coordKey(to)}`;
}

function toRad(deg: number): number {
  return (deg * Math.PI) / 180;
}

export function haversineKm(
  a: LatLng,
  b: LatLng,
): { straightKm: number; roadKm: number; minutes: number } {
  const R = 6371;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const sinLat = Math.sin(dLat / 2);
  const sinLng = Math.sin(dLng / 2);
  const h =
    sinLat * sinLat +
    Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * sinLng * sinLng;
  const straightKm = 2 * R * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
  const roadKm = Math.round(straightKm * 1.28 * 10) / 10;
  const minutes =
    straightKm < 0.08 ? 0 : Math.max(4, Math.round((roadKm / 30) * 60 + 2));
  return { straightKm, roadKm, minutes };
}

const routeCache: Record<string, RouteSegmentResult> = {};

async function fetchOsmJson(
  url: string,
): Promise<{ ok: boolean; status: number; bodyText: string }> {
  if (typeof window !== 'undefined' && !hasExternalMapsConsent()) {
    return { ok: false, status: 451, bodyText: '' };
  }
  if (isElectronEnvironment() && window.irpElectron?.fetchOsmJson) {
    return window.irpElectron.fetchOsmJson(url);
  }
  try {
    const res = await fetch(url, {
      method: 'GET',
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(10_000),
    });
    return { ok: res.ok, status: res.status, bodyText: await res.text() };
  } catch {
    return { ok: false, status: 0, bodyText: '' };
  }
}

export async function fetchOsrmRouteSegment(
  from: LatLng,
  to: LatLng,
  settings: RoutingSettings,
): Promise<RouteSegmentResult> {
  const straightFallback = (): RouteSegmentResult => {
    const est = haversineKm(from, to);
    return {
      minutes: est.minutes,
      km: est.roadKm,
      coordinates: [
        [from.lat, from.lng],
        [to.lat, to.lng],
      ],
      source: 'straight',
    };
  };

  if (coordKey(from) === coordKey(to) || haversineKm(from, to).straightKm < 0.08) {
    return {
      minutes: 0,
      km: 0,
      coordinates: [[from.lat, from.lng]],
      source: settings.enableExternalRouting ? 'osrm' : 'straight',
    };
  }

  const pk = coordPairKey(from, to);
  if (routeCache[pk]) return routeCache[pk];
  if (!settings.enableExternalRouting || (typeof window !== 'undefined' && !hasExternalMapsConsent())) {
    return straightFallback();
  }

  const baseUrl = settings.osrmBaseUrl.trim().replace(/\/+$/, '');
  const url = `${baseUrl}/route/v1/driving/${from.lng},${from.lat};${to.lng},${to.lat}?overview=full&geometries=geojson`;
  const res = await fetchOsmJson(url);
  if (!res.ok) return straightFallback();

  try {
    const parsed = JSON.parse(res.bodyText) as {
      code?: string;
      routes?: Array<{
        duration?: number;
        distance?: number;
        geometry?: { coordinates?: Array<[number, number]> };
      }>;
    };
    const route = parsed.routes?.[0];
    const coords = route?.geometry?.coordinates;
    if (
      parsed.code !== 'Ok' ||
      !route ||
      typeof route.duration !== 'number' ||
      typeof route.distance !== 'number' ||
      !Array.isArray(coords) ||
      coords.length === 0
    ) {
      return straightFallback();
    }

    const segment: RouteSegmentResult = {
      minutes: route.distance < 80 ? 0 : Math.max(2, Math.round(route.duration / 60 + 2)),
      km: route.distance < 80 ? 0 : Math.round((route.distance / 1000) * 10) / 10,
      coordinates: coords.map(([lng, lat]) => [lat, lng]),
      source: 'osrm',
    };
    routeCache[pk] = segment;
    return segment;
  } catch {
    return straightFallback();
  }
}

const GEOCODE_CACHE_LIMIT = 500;
const GEOCODE_MISS_TTL_MS = 10 * 60 * 1000;
const geocodeCache = new Map<
  string,
  { value: GeocodeResult | null; cachedAt: number }
>();

export function clearFrontendGeocodeCache(): void {
  geocodeCache.clear();
}

function getCachedGeocode(
  key: string,
): { hit: true; value: GeocodeResult | null } | { hit: false } {
  const entry = geocodeCache.get(key);
  if (!entry) return { hit: false };
  if (entry.value === null && Date.now() - entry.cachedAt > GEOCODE_MISS_TTL_MS) {
    geocodeCache.delete(key);
    return { hit: false };
  }
  return { hit: true, value: entry.value };
}

function setCachedGeocode(key: string, value: GeocodeResult | null): void {
  if (geocodeCache.size >= GEOCODE_CACHE_LIMIT) {
    const oldest = geocodeCache.keys().next().value;
    if (oldest !== undefined) geocodeCache.delete(oldest);
  }
  geocodeCache.set(key, { value, cachedAt: Date.now() });
}

function stripHouseNumber(street: string): string {
  return street
    .trim()
    .replace(/\s+\d+(?:[\s\-\/]*\d*[a-zA-Z]?)\s*$/u, '')
    .trim();
}

async function queryOsmGeocoders(query: string): Promise<GeocodeResult | null> {
  const photonUrl = `https://photon.komoot.io/api/?q=${encodeURIComponent(query)}&limit=1`;
  const photonRes = await fetchOsmJson(photonUrl);
  if (photonRes.ok) {
    try {
      const parsed = JSON.parse(photonRes.bodyText) as {
        features?: Array<{
          geometry?: { coordinates?: [number, number] };
          properties?: {
            name?: string;
            street?: string;
            housenumber?: string;
            postcode?: string;
            city?: string;
          };
        }>;
      };
      const feat = parsed.features?.[0];
      const coords = feat?.geometry?.coordinates;
      if (Array.isArray(coords) && coords.length >= 2) {
        const [lng, lat] = coords;
        if (Number.isFinite(lat) && Number.isFinite(lng)) {
          const props = feat?.properties ?? {};
          const labelParts = [
            props.street
              ? `${props.street}${props.housenumber ? ` ${props.housenumber}` : ''}`
              : props.name,
            props.postcode,
            props.city,
          ].filter(Boolean);
          return {
            lat: Math.round(lat * 1_000_000) / 1_000_000,
            lng: Math.round(lng * 1_000_000) / 1_000_000,
            displayLabel: labelParts.join(', ') || query,
            provider: 'photon',
          };
        }
      }
    } catch {
      // Fallback to Nominatim
    }
  }

  const nominatimUrl = `https://nominatim.openstreetmap.org/search?format=json&limit=1&countrycodes=de&q=${encodeURIComponent(query)}`;
  const nomRes = await fetchOsmJson(nominatimUrl);
  if (nomRes.ok) {
    try {
      const items = JSON.parse(nomRes.bodyText) as Array<{
        lat?: string;
        lon?: string;
        display_name?: string;
      }>;
      const first = items?.[0];
      if (first?.lat && first?.lon) {
        const lat = Number(first.lat);
        const lng = Number(first.lon);
        if (Number.isFinite(lat) && Number.isFinite(lng)) {
          return {
            lat: Math.round(lat * 1_000_000) / 1_000_000,
            lng: Math.round(lng * 1_000_000) / 1_000_000,
            displayLabel: first.display_name ?? query,
            provider: 'nominatim',
          };
        }
      }
    } catch {
      return null;
    }
  }
  return null;
}

export async function geocodeAddressOsm(
  address: { street: string; postalCode: string; city: string },
  mode: RoutingSettings['geocodingMode'] = 'address',
): Promise<GeocodeResult | null> {
  const street = address.street.trim();
  const postalCode = address.postalCode.trim();
  const city = address.city.trim();
  const cityPart = [postalCode, city].filter(Boolean).join(' ');

  const cacheKey = `${mode}:${street.toLowerCase()}|${postalCode.toLowerCase()}|${city.toLowerCase()}`;
  const cached = getCachedGeocode(cacheKey);
  if (cached.hit) return cached.value;

  const queries: string[] = [];
  if (mode === 'postal_only') {
    const q = [cityPart, 'Deutschland'].filter(Boolean).join(', ');
    if (q && q !== 'Deutschland') {
      queries.push(q);
    } else if (street) {
      queries.push(`${street}, Deutschland`);
    }
  } else {
    const full = [street, cityPart, 'Deutschland'].filter(Boolean).join(', ');
    if (full && full !== 'Deutschland') queries.push(full);
    const streetNoNum = stripHouseNumber(street);
    if (streetNoNum && streetNoNum !== street) {
      const fallbackQ = [streetNoNum, cityPart, 'Deutschland']
        .filter(Boolean)
        .join(', ');
      if (fallbackQ && fallbackQ !== full) queries.push(fallbackQ);
    }
  }

  if (queries.length === 0) {
    setCachedGeocode(cacheKey, null);
    return null;
  }

  let result: GeocodeResult | null = null;
  for (const query of queries) {
    result = await queryOsmGeocoders(query);
    if (result) break;
  }

  setCachedGeocode(cacheKey, result);
  return result;
}

export async function geocodeFreeformAddressOsm(
  addressText: string,
  mode: RoutingSettings['geocodingMode'] = 'address',
): Promise<GeocodeResult | null> {
  const clean = addressText.trim();
  if (!clean) return null;

  if (mode === 'postal_only') {
    const plzMatch = clean.match(/\b(\d{5})\b\s*([^,]*)/);
    if (plzMatch) {
      return geocodeAddressOsm(
        { street: '', postalCode: plzMatch[1], city: (plzMatch[2] ?? '').trim() },
        'postal_only',
      );
    }
    const commaParts = clean
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    if (commaParts.length > 1) {
      return geocodeAddressOsm(
        { street: '', postalCode: '', city: commaParts[commaParts.length - 1] },
        'postal_only',
      );
    }
    return null;
  }

  const structuredMatch = clean.match(/^([^,]+),\s*(\d{5})\s+(.+)$/);
  if (structuredMatch) {
    return geocodeAddressOsm(
      {
        street: structuredMatch[1].trim(),
        postalCode: structuredMatch[2].trim(),
        city: structuredMatch[3].trim(),
      },
      'address',
    );
  }

  const cacheKey = `free:${clean.toLowerCase()}`;
  const cached = getCachedGeocode(cacheKey);
  if (cached.hit) return cached.value;

  const hasCountry = /\b(deutschland|germany)\b/i.test(clean);
  const query = hasCountry ? clean : `${clean}, Deutschland`;
  const result = await queryOsmGeocoders(query);
  setCachedGeocode(cacheKey, result);
  return result;
}

export async function resolveFormCoordsOnSave(params: {
  address: { street: string; postalCode: string; city: string };
  latText: string;
  lngText: string;
  previous?: {
    street: string;
    postalCode: string;
    city: string;
    lat: number | null;
    lng: number | null;
  } | null;
  mode: RoutingSettings['geocodingMode'];
}): Promise<{ lat: number | null; lng: number | null }> {
  const street = params.address.street.trim();
  const postalCode = params.address.postalCode.trim();
  const city = params.address.city.trim();

  const parsedLat = params.latText.trim() ? Number(params.latText) : null;
  const parsedLng = params.lngText.trim() ? Number(params.lngText) : null;
  const currentLat =
    parsedLat !== null && Number.isFinite(parsedLat) ? parsedLat : null;
  const currentLng =
    parsedLng !== null && Number.isFinite(parsedLng) ? parsedLng : null;

  const hasAddress = Boolean(street || postalCode || city);
  const addressChanged = Boolean(
    params.previous &&
      (params.previous.street.trim() !== street ||
        params.previous.postalCode.trim() !== postalCode ||
        params.previous.city.trim() !== city),
  );
  const coordsUnchanged = Boolean(
    params.previous &&
      currentLat === params.previous.lat &&
      currentLng === params.previous.lng,
  );

  if (
    hasAddress &&
    (currentLat === null || currentLng === null || (addressChanged && coordsUnchanged))
  ) {
    try {
      const geo = await geocodeAddressOsm(
        { street, postalCode, city },
        params.mode,
      );
      if (geo) {
        return { lat: geo.lat, lng: geo.lng };
      }
      if (addressChanged && coordsUnchanged) {
        return { lat: null, lng: null };
      }
    } catch {
      // Non-blocking fallback: backend also attempts geocoding on save
    }
  }

  return { lat: currentLat, lng: currentLng };
}
