import type { BranchDto, RoutingSettings, StudentDto } from '../types.js';
import {
  coordKey,
  coordPairKey,
  type LatLng,
  type RoadMatrix,
  type RoadMatrixEntry,
} from './distance.js';

const MATRIX_CACHE_LIMIT = 1500;
const matrixCache: RoadMatrix = {};

function putCachedPair(key: string, entry: RoadMatrixEntry): void {
  const keys = Object.keys(matrixCache);
  if (keys.length >= MATRIX_CACHE_LIMIT) {
    for (const oldest of keys.slice(0, 300)) {
      delete matrixCache[oldest];
    }
  }
  matrixCache[key] = entry;
}

export function collectPlannableCoordinates(
  branches: BranchDto[],
  students: StudentDto[],
): LatLng[] {
  const seen = new Set<string>();
  const points: LatLng[] = [];

  const pushPoint = (lat: number | null, lng: number | null) => {
    if (typeof lat !== 'number' || typeof lng !== 'number') return;
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) return;
    const pt = { lat, lng };
    const k = coordKey(pt);
    if (seen.has(k)) return;
    seen.add(k);
    points.push(pt);
  };

  for (const b of branches) {
    if (b.isActive) pushPoint(b.lat, b.lng);
  }
  for (const s of students) {
    if (s.studentStatus === 'active' && s.isActive) {
      pushPoint(s.homeLat, s.homeLng);
    }
  }
  return points;
}

function osrmDurationToMinutes(durationSeconds: number, distanceMeters: number): number {
  if (distanceMeters < 80) return 0;
  return Math.max(2, Math.round(durationSeconds / 60 + 2));
}

function osrmDistanceToKm(distanceMeters: number): number {
  if (distanceMeters < 80) return 0;
  return Math.round((distanceMeters / 1000) * 10) / 10;
}

export async function fetchOsrmDistanceMatrix(
  points: LatLng[],
  settings: RoutingSettings,
): Promise<{
  matrix: RoadMatrix;
  source: 'osrm' | 'heuristic';
  warning?: string;
}> {
  const unique: LatLng[] = [];
  const seen = new Set<string>();
  for (const p of points) {
    if (!Number.isFinite(p.lat) || !Number.isFinite(p.lng)) continue;
    const k = coordKey(p);
    if (!seen.has(k)) {
      seen.add(k);
      unique.push(p);
    }
    if (unique.length >= 60) break;
  }

  if (unique.length < 2 || !settings.enableExternalRouting) {
    return { matrix: {}, source: 'heuristic' };
  }

  const result: RoadMatrix = {};
  let missingPairs = false;

  for (let i = 0; i < unique.length; i += 1) {
    for (let j = 0; j < unique.length; j += 1) {
      if (i === j) continue;
      const pk = coordPairKey(unique[i], unique[j]);
      if (matrixCache[pk]) {
        result[pk] = matrixCache[pk];
      } else {
        missingPairs = true;
      }
    }
  }

  if (!missingPairs) {
    return { matrix: result, source: 'osrm' };
  }

  const baseUrl = (settings.osrmBaseUrl || 'https://router.project-osrm.org')
    .trim()
    .replace(/\/+$/, '');
  const coordsParam = unique.map((p) => `${p.lng},${p.lat}`).join(';');
  const url = `${baseUrl}/table/v1/driving/${coordsParam}?annotations=duration,distance`;

  try {
    const res = await fetch(url, {
      method: 'GET',
      headers: {
        Accept: 'application/json',
        'User-Agent': 'InstructorRoutePilot/1.0',
      },
      signal: AbortSignal.timeout(8_000),
    });

    if (!res.ok) {
      return {
        matrix: result,
        source: 'heuristic',
        warning:
          'OSRM-Straßenrouting momentan nicht erreichbar — verwende lokale Koordinaten-/PLZ-Schätzung.',
      };
    }

    const parsed = (await res.json()) as {
      code?: string;
      durations?: Array<Array<number | null>>;
      distances?: Array<Array<number | null>>;
    };
    if (
      parsed.code !== 'Ok' ||
      !Array.isArray(parsed.durations) ||
      !Array.isArray(parsed.distances)
    ) {
      return {
        matrix: result,
        source: 'heuristic',
        warning: 'OSRM-Antwort unvollständig — lokale Schätzung verwendet.',
      };
    }

    for (let i = 0; i < unique.length; i += 1) {
      for (let j = 0; j < unique.length; j += 1) {
        if (i === j) continue;
        const dur = parsed.durations[i]?.[j];
        const dist = parsed.distances[i]?.[j];
        if (typeof dur === 'number' && typeof dist === 'number') {
          const entry: RoadMatrixEntry = {
            minutes: osrmDurationToMinutes(dur, dist),
            km: osrmDistanceToKm(dist),
          };
          const pk = coordPairKey(unique[i], unique[j]);
          result[pk] = entry;
          putCachedPair(pk, entry);
        }
      }
    }
    return { matrix: result, source: 'osrm' };
  } catch {
    return {
      matrix: result,
      source: 'heuristic',
      warning:
        'OSRM-Straßenrouting Zeitüberschreitung — lokale Koordinaten-/PLZ-Schätzung aktiv.',
    };
  }
}
