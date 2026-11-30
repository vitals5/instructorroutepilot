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
  if (!settings.enableExternalRouting) return straightFallback();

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

export async function geocodeAddressOsm(
  address: { street: string; postalCode: string; city: string },
  mode: RoutingSettings['geocodingMode'] = 'address',
): Promise<GeocodeResult | null> {
  const cityPart = [address.postalCode.trim(), address.city.trim()]
    .filter(Boolean)
    .join(' ');
  const parts =
    mode === 'postal_only'
      ? [cityPart, 'Deutschland']
      : [address.street.trim(), cityPart, 'Deutschland'];

  const query = parts.filter(Boolean).join(', ');
  if (!query || query === 'Deutschland') return null;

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
