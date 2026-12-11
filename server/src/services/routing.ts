import { getPool } from '../db.js';
import type {
  BranchDto,
  InstructorProfileDto,
  PlannedRideDto,
  RoutingSettings,
  SpecialLocationDto,
  StudentDto,
} from '../types.js';
import {
  coordKey,
  coordPairKey,
  haversineKm,
  type LatLng,
  type RoadMatrix,
  type RoadMatrixEntry,
} from './distance.js';
import {
  inferSegmentsFromDistanceDuration,
  parseOsrmRouteStepsToSegments,
  type OsrmRouteLike,
  type SegmentDurationsSec,
} from './trafficProfiles.js';

const MATRIX_CACHE_LIMIT = 1500;
const matrixCache: RoadMatrix = {};

const SEGMENT_CACHE_LIMIT = 2000;
const segmentCache = new Map<string, SegmentDurationsSec>();

export function clearSegmentCacheForTests(): void {
  segmentCache.clear();
  for (const k of Object.keys(matrixCache)) {
    delete matrixCache[k];
  }
}

const GEOCODE_CACHE_LIMIT = 1000;
const GEOCODE_MISS_TTL_MS = 10 * 60 * 1000;
const geocodeCache = new Map<
  string,
  { value: LatLng | null; cachedAt: number }
>();

export function clearGeocodeCacheForTests(): void {
  geocodeCache.clear();
}

function roundCoord(value: number): number {
  return Math.round(value * 1_000_000) / 1_000_000;
}

function setCachedGeocode(key: string, value: LatLng | null): void {
  if (geocodeCache.size >= GEOCODE_CACHE_LIMIT) {
    const oldest = geocodeCache.keys().next().value;
    if (oldest !== undefined) geocodeCache.delete(oldest);
  }
  geocodeCache.set(key, { value, cachedAt: Date.now() });
}

function getCachedGeocode(
  key: string,
): { hit: true; value: LatLng | null } | { hit: false } {
  const entry = geocodeCache.get(key);
  if (!entry) return { hit: false };
  if (entry.value === null && Date.now() - entry.cachedAt > GEOCODE_MISS_TTL_MS) {
    geocodeCache.delete(key);
    return { hit: false };
  }
  return { hit: true, value: entry.value };
}

function stripHouseNumber(street: string): string {
  return street
    .trim()
    .replace(/\s+\d+(?:[\s\-\/]*\d*[a-zA-Z]?)\s*$/u, '')
    .trim();
}

async function lookupOsmQuery(query: string): Promise<LatLng | null> {
  const photonUrl = `https://photon.komoot.io/api/?q=${encodeURIComponent(query)}&limit=1`;
  try {
    const res = await fetch(photonUrl, {
      method: 'GET',
      headers: {
        Accept: 'application/json',
        'User-Agent': 'InstructorRoutePilot/1.0',
      },
      signal: AbortSignal.timeout(1_800),
    });
    if (res.ok) {
      const parsed = (await res.json()) as {
        features?: Array<{
          geometry?: { coordinates?: [number, number] };
        }>;
      };
      const coords = parsed.features?.[0]?.geometry?.coordinates;
      if (Array.isArray(coords) && coords.length >= 2) {
        const [lng, lat] = coords;
        if (Number.isFinite(lat) && Number.isFinite(lng)) {
          return { lat: roundCoord(lat), lng: roundCoord(lng) };
        }
      }
    }
  } catch {
    // Fallback to Nominatim
  }

  const nominatimUrl = `https://nominatim.openstreetmap.org/search?format=json&limit=1&countrycodes=de&q=${encodeURIComponent(query)}`;
  try {
    const res = await fetch(nominatimUrl, {
      method: 'GET',
      headers: {
        Accept: 'application/json',
        'User-Agent': 'InstructorRoutePilot/1.0',
      },
      signal: AbortSignal.timeout(1_800),
    });
    if (res.ok) {
      const items = (await res.json()) as Array<{
        lat?: string;
        lon?: string;
      }>;
      const first = items?.[0];
      if (first?.lat && first?.lon) {
        const lat = Number(first.lat);
        const lng = Number(first.lon);
        if (Number.isFinite(lat) && Number.isFinite(lng)) {
          return { lat: roundCoord(lat), lng: roundCoord(lng) };
        }
      }
    }
  } catch {
    // Lookup failed
  }

  return null;
}

export async function geocodeAddressServer(
  address: { street: string; postalCode: string; city: string },
  mode: RoutingSettings['geocodingMode'] = 'address',
): Promise<LatLng | null> {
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
      // Single town/place name entered without PLZ or comma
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

  let result: LatLng | null = null;
  for (const query of queries) {
    result = await lookupOsmQuery(query);
    if (result) break;
  }

  setCachedGeocode(cacheKey, result);
  return result;
}

export async function geocodeFreeformAddressServer(
  addressText: string,
  mode: RoutingSettings['geocodingMode'] = 'address',
): Promise<LatLng | null> {
  const clean = addressText.trim();
  if (!clean) return null;

  if (mode === 'postal_only') {
    const plzMatch = clean.match(/\b(\d{5})\b\s*([^,]*)/);
    if (plzMatch) {
      return geocodeAddressServer(
        { street: '', postalCode: plzMatch[1], city: (plzMatch[2] ?? '').trim() },
        'postal_only',
      );
    }
    const commaParts = clean
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    if (commaParts.length > 1) {
      return geocodeAddressServer(
        { street: '', postalCode: '', city: commaParts[commaParts.length - 1] },
        'postal_only',
      );
    }
    return null;
  }

  const structuredMatch = clean.match(/^([^,]+),\s*(\d{5})\s+(.+)$/);
  if (structuredMatch) {
    return geocodeAddressServer(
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
  const result = await lookupOsmQuery(query);
  setCachedGeocode(cacheKey, result);
  return result;
}

export interface OverrideCoordsResult {
  lat: number | null;
  lng: number | null;
}

/**
 * Determines GPS coordinates for every non-empty `pickupOverrideAddress` of the given
 * availability slots. Re-uses previously stored coordinates when the address is unchanged,
 * and geocodes each new unique address only once.
 */
export async function resolveAvailabilityOverrideCoords(
  slots: Array<{ pickupOverrideAddress?: string | null; isExclusion?: boolean }>,
  previous: Array<{ address: string | null; lat: number | null; lng: number | null }>,
  mode: RoutingSettings['geocodingMode'],
  geocoder: (
    addressText: string,
    mode: RoutingSettings['geocodingMode'],
  ) => Promise<LatLng | null> = geocodeFreeformAddressServer,
): Promise<OverrideCoordsResult[]> {
  const known = new Map<string, LatLng>();
  for (const p of previous) {
    const key = p.address?.trim().toLowerCase();
    if (key && typeof p.lat === 'number' && typeof p.lng === 'number') {
      known.set(key, { lat: p.lat, lng: p.lng });
    }
  }

  const lookedUp = new Map<string, LatLng | null>();
  const results: OverrideCoordsResult[] = [];

  for (const slot of slots) {
    const addr = slot.pickupOverrideAddress?.trim();
    if (!addr || slot.isExclusion) {
      results.push({ lat: null, lng: null });
      continue;
    }
    const key = addr.toLowerCase();
    const reuse = known.get(key);
    if (reuse) {
      results.push({ lat: reuse.lat, lng: reuse.lng });
      continue;
    }
    if (!lookedUp.has(key)) {
      let coords: LatLng | null = null;
      try {
        coords = await geocoder(addr, mode);
      } catch {
        coords = null;
      }
      lookedUp.set(key, coords);
    }
    const found = lookedUp.get(key) ?? null;
    results.push({ lat: found?.lat ?? null, lng: found?.lng ?? null });
  }

  return results;
}

export async function ensureMissingCoordinatesForInstructor(params: {
  instructorId: string;
  schoolId?: string | null;
  branches: BranchDto[];
  students: StudentDto[];
  specialLocations?: SpecialLocationDto[];
  instructorProfile?: InstructorProfileDto | null;
  geocodingMode: RoutingSettings['geocodingMode'];
  maxItems?: number;
  onProgress?: (done: number, total: number) => void;
  abortSignal?: AbortSignal;
}): Promise<{ updatedBranches: number; updatedStudents: number; updatedInstructor: boolean }> {
  const limit = Math.max(1, params.maxItems ?? 15);
  let remaining = limit;
  let updatedBranches = 0;
  let updatedStudents = 0;
  let updatedInstructor = false;
  const pool = getPool();
  const schoolScopeId = params.schoolId ?? params.instructorId;

  const needsInstructorHome = Boolean(
    params.instructorProfile &&
      (params.instructorProfile.homeLat === null || params.instructorProfile.homeLng === null) &&
      (params.instructorProfile.homeStreet.trim() ||
        params.instructorProfile.homePostalCode.trim() ||
        params.instructorProfile.homeCity.trim()),
  );

  const missingBranches = [...params.branches]
    .sort((a, b) => Number(b.isActive) - Number(a.isActive))
    .filter(
      (b) =>
        (b.lat === null || b.lng === null) &&
        Boolean(b.street.trim() || b.postalCode.trim() || b.city.trim()),
    );

  const missingStudents = [...params.students]
    .sort(
      (a, b) =>
        Number(b.isActive && b.studentStatus === 'active') -
        Number(a.isActive && a.studentStatus === 'active'),
    )
    .filter(
      (s) =>
        (s.homeLat === null || s.homeLng === null) &&
        Boolean(s.homeStreet.trim() || s.homePostalCode.trim() || s.homeCity.trim()),
    );

  let missingOverridesCount = 0;
  for (const student of params.students) {
    for (const loc of student.savedLocations ?? []) {
      if (
        (loc.latitude == null || loc.longitude == null) &&
        Boolean(loc.street.trim() || loc.postalCode.trim() || loc.city.trim())
      ) {
        missingOverridesCount += 1;
      }
    }
    for (const avail of student.availabilities) {
      if (avail.isExclusion) continue;
      const pickupAddr = avail.pickupAdhocAddress?.trim() || avail.pickupOverrideAddress?.trim();
      const pickupLat = avail.pickupAdhocLat ?? avail.pickupOverrideLat;
      const pickupLng = avail.pickupAdhocLng ?? avail.pickupOverrideLng;
      if (pickupAddr && (pickupLat == null || pickupLng == null)) {
        missingOverridesCount += 1;
      }
      if (
        avail.dropoffAdhocAddress?.trim() &&
        (avail.dropoffAdhocLat == null || avail.dropoffAdhocLng == null)
      ) {
        missingOverridesCount += 1;
      }
    }
  }
  const missingSpecials = (params.specialLocations ?? []).filter(
    (sp) =>
      sp.isActive &&
      (sp.latitude == null || sp.longitude == null) &&
      Boolean(sp.street.trim() || sp.postalCode.trim() || sp.city.trim()),
  );

  const totalWork = Math.min(
    limit,
    (needsInstructorHome ? 1 : 0) +
      missingBranches.length +
      missingStudents.length +
      missingSpecials.length +
      missingOverridesCount,
  );
  let doneCount = 0;
  if (totalWork > 0) {
    params.onProgress?.(0, totalWork);
  }

  if (needsInstructorHome && params.instructorProfile && remaining > 0 && !params.abortSignal?.aborted) {
    remaining -= 1;
    const coords = await geocodeAddressServer(
      {
        street: params.instructorProfile.homeStreet,
        postalCode: params.instructorProfile.homePostalCode,
        city: params.instructorProfile.homeCity,
      },
      params.geocodingMode,
    );
    doneCount += 1;
    params.onProgress?.(doneCount, totalWork);
    if (coords) {
      await pool.query(
        `UPDATE users SET home_lat = $1, home_lng = $2, updated_at = NOW()
         WHERE id = $3 AND role IN ('instructor', 'school_admin')`,
        [coords.lat, coords.lng, params.instructorId],
      );
      params.instructorProfile.homeLat = coords.lat;
      params.instructorProfile.homeLng = coords.lng;
      updatedInstructor = true;
    }
  }

  for (const branch of missingBranches) {
    if (remaining <= 0 || params.abortSignal?.aborted) break;
    remaining -= 1;
    const coords = await geocodeAddressServer(
      { street: branch.street, postalCode: branch.postalCode, city: branch.city },
      params.geocodingMode,
    );
    doneCount += 1;
    params.onProgress?.(doneCount, totalWork);
    if (!coords) continue;

    await pool.query(
      'UPDATE branches SET lat = $1, lng = $2 WHERE id = $3 AND (school_id = $4 OR instructor_id = $4)',
      [coords.lat, coords.lng, branch.id, schoolScopeId],
    );
    await pool.query(
      `UPDATE planned_rides SET pickup_lat = $1, pickup_lng = $2, updated_at = NOW()
       WHERE (school_id = $3 OR instructor_id = $3) AND branch_id = $4 AND pickup_type = 'branch'
         AND (pickup_lat IS NULL OR pickup_lng IS NULL)`,
      [coords.lat, coords.lng, schoolScopeId, branch.id],
    );
    await pool.query(
      `UPDATE planned_rides SET dropoff_lat = $1, dropoff_lng = $2, updated_at = NOW()
       WHERE (school_id = $3 OR instructor_id = $3) AND branch_id = $4 AND dropoff_type = 'branch'
         AND (dropoff_lat IS NULL OR dropoff_lng IS NULL)`,
      [coords.lat, coords.lng, schoolScopeId, branch.id],
    );
    branch.lat = coords.lat;
    branch.lng = coords.lng;
    updatedBranches += 1;
  }

  for (const student of missingStudents) {
    if (remaining <= 0 || params.abortSignal?.aborted) break;
    remaining -= 1;
    const coords = await geocodeAddressServer(
      {
        street: student.homeStreet,
        postalCode: student.homePostalCode,
        city: student.homeCity,
      },
      params.geocodingMode,
    );
    doneCount += 1;
    params.onProgress?.(doneCount, totalWork);
    if (!coords) continue;

    await pool.query(
      `UPDATE users SET home_lat = $1, home_lng = $2, updated_at = NOW()
       WHERE id = $3 AND (school_id = $4 OR instructor_id = $4) AND role = 'student'`,
      [coords.lat, coords.lng, student.id, schoolScopeId],
    );
    await pool.query(
      `UPDATE planned_rides SET pickup_lat = $1, pickup_lng = $2, updated_at = NOW()
       WHERE (school_id = $3 OR instructor_id = $3) AND student_id = $4 AND pickup_type = 'home'
         AND (pickup_lat IS NULL OR pickup_lng IS NULL)`,
      [coords.lat, coords.lng, schoolScopeId, student.id],
    );
    await pool.query(
      `UPDATE planned_rides SET dropoff_lat = $1, dropoff_lng = $2, updated_at = NOW()
       WHERE (school_id = $3 OR instructor_id = $3) AND student_id = $4 AND dropoff_type = 'home'
         AND (dropoff_lat IS NULL OR dropoff_lng IS NULL)`,
      [coords.lat, coords.lng, schoolScopeId, student.id],
    );
    student.homeLat = coords.lat;
    student.homeLng = coords.lng;
    updatedStudents += 1;
  }

  for (const sp of missingSpecials) {
    if (remaining <= 0 || params.abortSignal?.aborted) break;
    remaining -= 1;
    const coords = await geocodeAddressServer(
      { street: sp.street, postalCode: sp.postalCode, city: sp.city },
      params.geocodingMode,
    );
    doneCount += 1;
    params.onProgress?.(doneCount, totalWork);
    if (!coords) continue;
    await pool
      .query(
        'UPDATE special_locations SET latitude = $1, longitude = $2, updated_at = NOW() WHERE id = $3 AND school_id = $4',
        [coords.lat, coords.lng, sp.id, schoolScopeId],
      )
      .catch(() => {});
    sp.latitude = coords.lat;
    sp.longitude = coords.lng;
  }

  for (const student of params.students) {
    for (const loc of student.savedLocations ?? []) {
      if (remaining <= 0 || params.abortSignal?.aborted) break;
      if (
        (loc.latitude != null && loc.longitude != null) ||
        !(loc.street.trim() || loc.postalCode.trim() || loc.city.trim())
      ) {
        continue;
      }
      remaining -= 1;
      const coords = await geocodeAddressServer(
        { street: loc.street, postalCode: loc.postalCode, city: loc.city },
        params.geocodingMode,
      );
      doneCount += 1;
      params.onProgress?.(doneCount, totalWork);
      if (!coords) continue;
      await pool
        .query(
          'UPDATE student_saved_locations SET latitude = $1, longitude = $2, updated_at = NOW() WHERE id = $3 AND student_id = $4',
          [coords.lat, coords.lng, loc.id, student.id],
        )
        .catch(() => {});
      loc.latitude = coords.lat;
      loc.longitude = coords.lng;
    }

    for (const avail of student.availabilities) {
      if (remaining <= 0 || params.abortSignal?.aborted) break;
      if (!avail.isExclusion) {
        const pickupAddr = avail.pickupAdhocAddress?.trim() || avail.pickupOverrideAddress?.trim();
        const pickupLat = avail.pickupAdhocLat ?? avail.pickupOverrideLat;
        const pickupLng = avail.pickupAdhocLng ?? avail.pickupOverrideLng;
        if (pickupAddr && (pickupLat == null || pickupLng == null)) {
          remaining -= 1;
          const coords = await geocodeFreeformAddressServer(pickupAddr, params.geocodingMode);
          doneCount += 1;
          params.onProgress?.(doneCount, totalWork);
          if (coords && avail.id) {
            await pool
              .query(
                `UPDATE student_availabilities
                 SET pickup_override_lat = $1, pickup_override_lng = $2,
                     pickup_adhoc_lat = $1, pickup_adhoc_lng = $2
                 WHERE id = $3 AND student_id = $4`,
                [coords.lat, coords.lng, avail.id, student.id],
              )
              .catch(() => {});
            avail.pickupOverrideLat = coords.lat;
            avail.pickupOverrideLng = coords.lng;
            avail.pickupAdhocLat = coords.lat;
            avail.pickupAdhocLng = coords.lng;
          }
        }

        if (
          remaining > 0 &&
          !params.abortSignal?.aborted &&
          avail.dropoffAdhocAddress?.trim() &&
          (avail.dropoffAdhocLat == null || avail.dropoffAdhocLng == null)
        ) {
          remaining -= 1;
          const coords = await geocodeFreeformAddressServer(
            avail.dropoffAdhocAddress.trim(),
            params.geocodingMode,
          );
          doneCount += 1;
          params.onProgress?.(doneCount, totalWork);
          if (coords && avail.id) {
            await pool
              .query(
                `UPDATE student_availabilities
                 SET dropoff_adhoc_lat = $1, dropoff_adhoc_lng = $2
                 WHERE id = $3 AND student_id = $4`,
                [coords.lat, coords.lng, avail.id, student.id],
              )
              .catch(() => {});
            avail.dropoffAdhocLat = coords.lat;
            avail.dropoffAdhocLng = coords.lng;
          }
        }
      }
    }
  }

  return { updatedBranches, updatedStudents, updatedInstructor };
}

export async function fillMissingLessonCoordinates(
  lessons: PlannedRideDto[],
  mode: RoutingSettings['geocodingMode'],
): Promise<void> {
  for (const lesson of lessons) {
    if (
      (lesson.pickupLat === null || lesson.pickupLng === null) &&
      lesson.pickupAddress.trim()
    ) {
      const coords = await geocodeFreeformAddressServer(lesson.pickupAddress, mode);
      if (coords) {
        lesson.pickupLat = coords.lat;
        lesson.pickupLng = coords.lng;
      }
    }

    if (
      (lesson.dropoffLat === null || lesson.dropoffLng === null) &&
      lesson.dropoffAddress.trim()
    ) {
      if (
        lesson.dropoffAddress.trim() === lesson.pickupAddress.trim() &&
        lesson.pickupLat !== null &&
        lesson.pickupLng !== null
      ) {
        lesson.dropoffLat = lesson.pickupLat;
        lesson.dropoffLng = lesson.pickupLng;
      } else {
        const coords = await geocodeFreeformAddressServer(lesson.dropoffAddress, mode);
        if (coords) {
          lesson.dropoffLat = coords.lat;
          lesson.dropoffLng = coords.lng;
        }
      }
    }
  }
}

function putCachedPair(key: string, entry: RoadMatrixEntry): void {
  const keys = Object.keys(matrixCache);
  if (keys.length >= MATRIX_CACHE_LIMIT) {
    for (const oldest of keys.slice(0, 300)) {
      delete matrixCache[oldest];
    }
  }
  matrixCache[key] = entry;
}

function putCachedSegment(key: string, seg: SegmentDurationsSec): void {
  if (segmentCache.size >= SEGMENT_CACHE_LIMIT) {
    const firstKey = segmentCache.keys().next().value;
    if (firstKey !== undefined) segmentCache.delete(firstKey);
  }
  segmentCache.set(key, seg);
}

/**
 * Resolves road distance and urban/rural/highway base segment durations between two coordinates.
 * Uses RAM cache -> PostgreSQL `route_segment_cache` (4-decimal grid ≈ 11m) -> OSRM steps route -> Haversine fallback.
 */
export async function resolveRouteSegmentsWithCache(
  from: LatLng,
  to: LatLng,
  settings: RoutingSettings,
  db?: { query: (sql: string, params?: unknown[]) => Promise<{ rows: Record<string, unknown>[] }> },
): Promise<{
  segments: SegmentDurationsSec;
  routingSource: 'osrm_cached' | 'osrm_live' | 'heuristic';
}> {
  const originHash = coordKey(from);
  const destHash = coordKey(to);
  if (originHash === destHash) {
    return {
      segments: { distanceM: 0, baseDurationSec: 0, urbanSec: 0, ruralSec: 0, highwaySec: 0 },
      routingSource: 'osrm_cached',
    };
  }

  const pairKey = `${originHash}->${destHash}`;
  const memHit = segmentCache.get(pairKey);
  if (memHit) {
    return { segments: memHit, routingSource: 'osrm_cached' };
  }

  const runner = db ?? getPool();
  try {
    const dbRes = await runner.query(
      `SELECT distance_m, base_duration_sec, urban_sec, rural_sec, highway_sec
         FROM route_segment_cache
        WHERE origin_hash = $1 AND dest_hash = $2
        LIMIT 1`,
      [originHash, destHash],
    );
    const row = dbRes.rows[0];
    if (row) {
      const seg: SegmentDurationsSec = {
        distanceM: Math.max(0, Number(row.distance_m ?? 0)),
        baseDurationSec: Math.max(0, Number(row.base_duration_sec ?? 0)),
        urbanSec: Math.max(0, Number(row.urban_sec ?? 0)),
        ruralSec: Math.max(0, Number(row.rural_sec ?? 0)),
        highwaySec: Math.max(0, Number(row.highway_sec ?? 0)),
      };
      putCachedSegment(pairKey, seg);
      return { segments: seg, routingSource: 'osrm_cached' };
    }
  } catch {
    // Pre-038 schema or minimal DB test mock
  }

  if (settings.enableExternalRouting) {
    const baseUrl = (settings.osrmBaseUrl || 'https://router.project-osrm.org')
      .trim()
      .replace(/\/+$/, '');
    const url = `${baseUrl}/route/v1/driving/${from.lng},${from.lat};${to.lng},${to.lat}?steps=true&overview=false`;
    try {
      const res = await fetch(url, {
        method: 'GET',
        headers: {
          Accept: 'application/json',
          'User-Agent': 'InstructorRoutePilot/1.0',
        },
        signal: AbortSignal.timeout(6_000),
      });
      if (res.ok) {
        const parsed = (await res.json()) as {
          code?: string;
          routes?: OsrmRouteLike[];
        };
        const route = parsed.code === 'Ok' ? parsed.routes?.[0] : undefined;
        if (route && typeof route.duration === 'number' && typeof route.distance === 'number') {
          const seg = parseOsrmRouteStepsToSegments(route);
          putCachedSegment(pairKey, seg);
          putCachedPair(pairKey, {
            minutes: osrmDurationToMinutes(seg.baseDurationSec, seg.distanceM),
            km: osrmDistanceToKm(seg.distanceM),
          });
          await runner
            .query(
              `INSERT INTO route_segment_cache (
                 origin_hash, dest_hash, distance_m, base_duration_sec,
                 urban_sec, rural_sec, highway_sec, updated_at
               ) VALUES ($1, $2, $3, $4, $5, $6, $7, NOW())
               ON CONFLICT (origin_hash, dest_hash) DO UPDATE
                 SET distance_m = EXCLUDED.distance_m,
                     base_duration_sec = EXCLUDED.base_duration_sec,
                     urban_sec = EXCLUDED.urban_sec,
                     rural_sec = EXCLUDED.rural_sec,
                     highway_sec = EXCLUDED.highway_sec,
                     updated_at = NOW()`,
              [
                originHash,
                destHash,
                seg.distanceM,
                seg.baseDurationSec,
                seg.urbanSec,
                seg.ruralSec,
                seg.highwaySec,
              ],
            )
            .catch(() => {});
          return { segments: seg, routingSource: 'osrm_live' };
        }
      }
    } catch {
      // Fallback to haversine heuristic below
    }
  }

  const hav = haversineKm(from, to);
  const heuristicSeg = inferSegmentsFromDistanceDuration(
    Math.round(hav.roadKm * 1000),
    Math.round(hav.minutes * 60),
  );
  return { segments: heuristicSeg, routingSource: 'heuristic' };
}

export function collectPlannableCoordinates(
  branches: BranchDto[],
  students: StudentDto[],
  instructorProfile?: InstructorProfileDto | null,
  specialLocations?: SpecialLocationDto[],
  lockedLessons?: PlannedRideDto[],
): LatLng[] {
  const seen = new Set<string>();
  const points: LatLng[] = [];

  const pushPoint = (lat: number | null | undefined, lng: number | null | undefined) => {
    if (typeof lat !== 'number' || typeof lng !== 'number') return;
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) return;
    const pt = { lat, lng };
    const k = coordKey(pt);
    if (seen.has(k)) return;
    seen.add(k);
    points.push(pt);
  };

  if (instructorProfile) {
    pushPoint(instructorProfile.homeLat, instructorProfile.homeLng);
    pushPoint(instructorProfile.endOfDayAnchorLat, instructorProfile.endOfDayAnchorLng);
  }
  for (const b of branches) {
    if (b.isActive) pushPoint(b.lat, b.lng);
  }
  for (const sp of specialLocations ?? []) {
    if (sp.isActive) pushPoint(sp.latitude, sp.longitude);
  }
  for (const s of students) {
    if (s.studentStatus === 'active' && s.isActive) {
      pushPoint(s.homeLat, s.homeLng);
      for (const loc of s.savedLocations ?? []) {
        pushPoint(loc.latitude, loc.longitude);
      }
      for (const avail of s.availabilities) {
        if (!avail.isExclusion) {
          if (avail.pickupOverrideAddress?.trim()) {
            pushPoint(avail.pickupOverrideLat ?? null, avail.pickupOverrideLng ?? null);
          }
          if (avail.pickupAdhocAddress?.trim()) {
            pushPoint(avail.pickupAdhocLat ?? null, avail.pickupAdhocLng ?? null);
          }
          if (avail.dropoffAdhocAddress?.trim()) {
            pushPoint(avail.dropoffAdhocLat ?? null, avail.dropoffAdhocLng ?? null);
          }
        }
      }
    }
  }
  for (const ride of lockedLessons ?? []) {
    pushPoint(ride.pickupLat, ride.pickupLng);
    pushPoint(ride.dropoffLat, ride.dropoffLng);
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
    if (unique.length >= 90) break;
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
          const inferredSeg = inferSegmentsFromDistanceDuration(dist, dur);
          putCachedSegment(pk, inferredSeg);
          void getPool()
            .query(
              `INSERT INTO route_segment_cache (
                 origin_hash, dest_hash, distance_m, base_duration_sec,
                 urban_sec, rural_sec, highway_sec, updated_at
               ) VALUES ($1, $2, $3, $4, $5, $6, $7, NOW())
               ON CONFLICT (origin_hash, dest_hash) DO NOTHING`,
              [
                coordKey(unique[i]),
                coordKey(unique[j]),
                inferredSeg.distanceM,
                inferredSeg.baseDurationSec,
                inferredSeg.urbanSec,
                inferredSeg.ruralSec,
                inferredSeg.highwaySec,
              ],
            )
            .catch(() => {});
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
