import type pg from 'pg';
import { getPool } from '../db.js';
import type {
  AvailabilityDropoffLocationType,
  AvailabilityPickupLocationType,
  AvailabilitySlotDto,
  BranchDto,
  LessonLocationType,
  RoutingSettings,
  SpecialLocationCategory,
  SpecialLocationDto,
  StudentDto,
  StudentLocationCategory,
  StudentSavedLocationDto,
} from '../types.js';
import { getWeekdayNumber, timeToMinutes } from './dateUtils.js';
import {
  formatAddress,
  parseSingleLineAddress,
  type LatLng,
  type LocationDescriptor,
} from './distance.js';
import { geocodeFreeformAddressServer } from './routing.js';

export const GEOCODING_FAILED_WARNING =
  'Adresse konnte auf der Karte nicht eindeutig gefunden werden – bitte Straße/PLZ prüfen';

export const STUDENT_LOCATION_CATEGORY_ANON_LABELS: Record<StudentLocationCategory, string> = {
  home: 'Wohnort',
  school: 'Schule',
  work: 'Arbeitsplatz',
  transit_hub: 'Bahnhof/Treffpunkt',
  custom: 'Sonderort',
};

export const SPECIAL_LOCATION_CATEGORY_ANON_LABELS: Record<SpecialLocationCategory, string> = {
  meeting_point: 'Treffpunkt',
  transit_hub: 'Bahnhof/Knoten',
  exam_center: 'Prüfstelle',
  practice_area: 'Übungsplatz',
  custom: 'Sonderort',
};

export interface ResolvedAvailabilityEndpoint {
  kind: 'home' | 'student_saved' | 'branch' | 'special_location' | 'adhoc' | 'flexible';
  lessonLocationType: LessonLocationType;
  locationId: string | null;
  category: StudentLocationCategory | SpecialLocationCategory;
  realLabel: string;
  realAddress: string;
  postalCode?: string;
  lat: number | null;
  lng: number | null;
  isFlexible: boolean;
}

export interface NormalizedAvailabilitySlotFields {
  pickupLocationType: AvailabilityPickupLocationType;
  pickupLocationId: string | null;
  pickupAdhocAddress: string | null;
  dropoffLocationType: AvailabilityDropoffLocationType;
  dropoffLocationId: string | null;
  dropoffAdhocAddress: string | null;
  legacyOverrideAddress: string | null;
}

interface RawSavedLocationRow {
  id: string;
  student_id: string;
  label: string;
  location_category: StudentLocationCategory;
  street: string;
  postal_code: string;
  city: string;
  latitude: number | null;
  longitude: number | null;
  is_default_home: boolean;
  created_at?: Date | string;
}

interface RawSpecialLocationRow {
  id: string;
  school_id: string;
  label: string;
  location_category: SpecialLocationCategory;
  street: string;
  postal_code: string;
  city: string;
  latitude: number | null;
  longitude: number | null;
  notes?: string | null;
  is_active: boolean;
  created_at?: Date | string;
}

function mapSavedLocationRow(r: RawSavedLocationRow): StudentSavedLocationDto {
  return {
    id: r.id,
    studentId: r.student_id,
    label: r.label,
    locationCategory: r.location_category ?? 'custom',
    street: r.street ?? '',
    postalCode: r.postal_code ?? '',
    city: r.city ?? '',
    latitude: typeof r.latitude === 'number' ? r.latitude : null,
    longitude: typeof r.longitude === 'number' ? r.longitude : null,
    isDefaultHome: Boolean(r.is_default_home),
    ...(r.created_at ? { createdAt: new Date(r.created_at).toISOString() } : {}),
  };
}

function mapSpecialLocationRow(r: RawSpecialLocationRow): SpecialLocationDto {
  return {
    id: r.id,
    schoolId: r.school_id,
    label: r.label,
    locationCategory: r.location_category ?? 'meeting_point',
    street: r.street ?? '',
    postalCode: r.postal_code ?? '',
    city: r.city ?? '',
    latitude: typeof r.latitude === 'number' ? r.latitude : null,
    longitude: typeof r.longitude === 'number' ? r.longitude : null,
    notes: r.notes ?? null,
    isActive: Boolean(r.is_active),
    ...(r.created_at ? { createdAt: new Date(r.created_at).toISOString() } : {}),
  };
}

export async function loadStudentSavedLocationsByStudentIds(
  studentIds: string[],
  db: pg.Pool | pg.PoolClient = getPool(),
): Promise<Map<string, StudentSavedLocationDto[]>> {
  const result = new Map<string, StudentSavedLocationDto[]>();
  if (studentIds.length === 0) return result;
  try {
    const res = await db.query<RawSavedLocationRow>(
      `SELECT id, student_id, label, location_category, street, postal_code, city,
              latitude, longitude, is_default_home, created_at
         FROM student_saved_locations
        WHERE student_id = ANY($1::uuid[])
        ORDER BY is_default_home DESC, created_at ASC`,
      [studentIds],
    );
    for (const row of res.rows) {
      const dto = mapSavedLocationRow(row);
      const list = result.get(dto.studentId) ?? [];
      list.push(dto);
      result.set(dto.studentId, list);
    }
  } catch {
    // Table may be absent in mock DB tests before migration
  }
  return result;
}

export async function loadStudentSavedLocations(
  studentId: string,
  db: pg.Pool | pg.PoolClient = getPool(),
): Promise<StudentSavedLocationDto[]> {
  const map = await loadStudentSavedLocationsByStudentIds([studentId], db);
  return map.get(studentId) ?? [];
}

export async function loadSchoolSpecialLocations(
  schoolId: string,
  db: pg.Pool | pg.PoolClient = getPool(),
): Promise<SpecialLocationDto[]> {
  if (!schoolId) return [];
  try {
    const res = await db.query<RawSpecialLocationRow>(
      `SELECT id, school_id, label, location_category, street, postal_code, city,
              latitude, longitude, notes, is_active, created_at
         FROM special_locations
        WHERE school_id = $1
        ORDER BY is_active DESC, label ASC, created_at ASC`,
      [schoolId],
    );
    return res.rows.map(mapSpecialLocationRow);
  } catch {
    return [];
  }
}

export async function syncStudentDefaultHomeLocation(params: {
  studentId: string;
  street: string;
  postalCode: string;
  city: string;
  lat: number | null;
  lng: number | null;
  db?: pg.Pool | pg.PoolClient;
}): Promise<void> {
  const db = params.db ?? getPool();
  const street = params.street.trim();
  const postalCode = params.postalCode.trim();
  const city = params.city.trim();
  const hasAddress = Boolean(street || postalCode || city);
  try {
    const existing = await db.query<{ id: string }>(
      `SELECT id
         FROM student_saved_locations
        WHERE student_id = $1 AND is_default_home = TRUE
        LIMIT 1`,
      [params.studentId],
    );
    if (existing.rows[0]) {
      await db.query(
        `UPDATE student_saved_locations
            SET street = $1,
                postal_code = $2,
                city = $3,
                latitude = $4,
                longitude = $5,
                updated_at = NOW()
          WHERE id = $6`,
        [street, postalCode, city, params.lat, params.lng, existing.rows[0].id],
      );
      return;
    }
    if (!hasAddress) return;
    await db.query(
      `INSERT INTO student_saved_locations (
         student_id, label, location_category, street, postal_code, city,
         latitude, longitude, is_default_home
       ) VALUES ($1, 'Wohnort', 'home', $2, $3, $4, $5, $6, TRUE)`,
      [params.studentId, street, postalCode, city, params.lat, params.lng],
    );
  } catch {
    // Non-fatal fallback for legacy mock DB test harnesses
  }
}

/**
 * Normalizes legacy pickupOverrideAddress and explicit pickup/dropoff location fields
 * into consistent database storage columns for student_availabilities.
 */
export function normalizeIncomingAvailabilitySlot(slot: {
  isExclusion?: boolean;
  pickupOverrideAddress?: string | null;
  pickupLocationType?: AvailabilityPickupLocationType;
  pickupLocationId?: string | null;
  pickupAdhocAddress?: string | null;
  dropoffLocationType?: AvailabilityDropoffLocationType;
  dropoffLocationId?: string | null;
  dropoffAdhocAddress?: string | null;
}): NormalizedAvailabilitySlotFields {
  if (slot.isExclusion) {
    return {
      pickupLocationType: 'student_location',
      pickupLocationId: null,
      pickupAdhocAddress: null,
      dropoffLocationType: 'same_as_pickup',
      dropoffLocationId: null,
      dropoffAdhocAddress: null,
      legacyOverrideAddress: null,
    };
  }

  const rawOverride = slot.pickupOverrideAddress?.trim() || null;
  const rawPickupAdhoc = slot.pickupAdhocAddress?.trim() || null;

  let pickupType: AvailabilityPickupLocationType = slot.pickupLocationType ?? 'student_location';
  let pickupId: string | null = slot.pickupLocationId ?? null;
  let pickupAdhoc: string | null = rawPickupAdhoc;

  if (!slot.pickupLocationType && rawOverride) {
    pickupType = 'custom_adhoc';
    pickupId = null;
    pickupAdhoc = rawOverride;
  } else if (pickupType === 'custom_adhoc') {
    pickupId = null;
    pickupAdhoc = rawPickupAdhoc || rawOverride;
    if (!pickupAdhoc) {
      pickupType = 'student_location';
    }
  } else {
    pickupAdhoc = null;
    if (pickupType === 'student_location' && !pickupId) {
      pickupId = null;
    }
  }

  let dropoffType: AvailabilityDropoffLocationType = slot.dropoffLocationType ?? 'same_as_pickup';
  let dropoffId: string | null = slot.dropoffLocationId ?? null;
  let dropoffAdhoc: string | null = slot.dropoffAdhocAddress?.trim() || null;

  if (dropoffType === 'same_as_pickup' || dropoffType === 'flexible') {
    dropoffId = null;
    dropoffAdhoc = null;
  } else if (dropoffType === 'custom_adhoc') {
    dropoffId = null;
    if (!dropoffAdhoc) {
      dropoffType = 'same_as_pickup';
    }
  } else {
    dropoffAdhoc = null;
  }

  return {
    pickupLocationType: pickupType,
    pickupLocationId: pickupId,
    pickupAdhocAddress: pickupAdhoc,
    dropoffLocationType: dropoffType,
    dropoffLocationId: dropoffId,
    dropoffAdhocAddress: dropoffAdhoc,
    legacyOverrideAddress: pickupType === 'custom_adhoc' ? pickupAdhoc : null,
  };
}

export interface AdhocCoordsResolutionResult {
  pickupCoords: Array<{ lat: number | null; lng: number | null }>;
  dropoffCoords: Array<{ lat: number | null; lng: number | null }>;
  failedAddresses: string[];
  geocodingWarning: string | null;
}

/**
 * Geocodes unique ad-hoc pickup and dropoff addresses for a list of availability slots,
 * reusing previously stored coordinates when the address text has not changed.
 */
export async function resolveAvailabilityAdhocCoords(params: {
  slots: Array<{
    isExclusion?: boolean;
    pickupOverrideAddress?: string | null;
    pickupLocationType?: AvailabilityPickupLocationType;
    pickupLocationId?: string | null;
    pickupAdhocAddress?: string | null;
    dropoffLocationType?: AvailabilityDropoffLocationType;
    dropoffLocationId?: string | null;
    dropoffAdhocAddress?: string | null;
  }>;
  previousSlots: Array<{
    pickupOverrideAddress?: string | null;
    pickupOverrideLat?: number | null;
    pickupOverrideLng?: number | null;
    pickupAdhocAddress?: string | null;
    pickupAdhocLat?: number | null;
    pickupAdhocLng?: number | null;
    dropoffAdhocAddress?: string | null;
    dropoffAdhocLat?: number | null;
    dropoffAdhocLng?: number | null;
  }>;
  geocodingMode: RoutingSettings['geocodingMode'];
  geocoder?: (
    addressText: string,
    mode: RoutingSettings['geocodingMode'],
  ) => Promise<LatLng | null>;
}): Promise<AdhocCoordsResolutionResult> {
  const geocoder = params.geocoder ?? geocodeFreeformAddressServer;
  const known = new Map<string, LatLng>();
  for (const prev of params.previousSlots) {
    const pairs: Array<[string | null | undefined, number | null | undefined, number | null | undefined]> = [
      [prev.pickupOverrideAddress, prev.pickupOverrideLat, prev.pickupOverrideLng],
      [prev.pickupAdhocAddress, prev.pickupAdhocLat, prev.pickupAdhocLng],
      [prev.dropoffAdhocAddress, prev.dropoffAdhocLat, prev.dropoffAdhocLng],
    ];
    for (const [addr, lat, lng] of pairs) {
      const k = addr?.trim().toLowerCase();
      if (k && typeof lat === 'number' && typeof lng === 'number') {
        known.set(k, { lat, lng });
      }
    }
  }

  const lookedUp = new Map<string, LatLng | null>();
  const resolveSingle = async (rawAddr: string | null): Promise<{ lat: number | null; lng: number | null; failed: string | null }> => {
    const clean = rawAddr?.trim();
    if (!clean) return { lat: null, lng: null, failed: null };
    const k = clean.toLowerCase();
    const reused = known.get(k);
    if (reused) return { lat: reused.lat, lng: reused.lng, failed: null };
    if (!lookedUp.has(k)) {
      let coords: LatLng | null = null;
      try {
        coords = await geocoder(clean, params.geocodingMode);
      } catch {
        coords = null;
      }
      lookedUp.set(k, coords);
    }
    const found = lookedUp.get(k) ?? null;
    return found
      ? { lat: found.lat, lng: found.lng, failed: null }
      : { lat: null, lng: null, failed: clean };
  };

  const pickupCoords: Array<{ lat: number | null; lng: number | null }> = [];
  const dropoffCoords: Array<{ lat: number | null; lng: number | null }> = [];
  const failedSet = new Set<string>();

  for (const rawSlot of params.slots) {
    const norm = normalizeIncomingAvailabilitySlot(rawSlot);
    const pRes = await resolveSingle(norm.pickupAdhocAddress);
    if (pRes.failed) failedSet.add(pRes.failed);
    pickupCoords.push({ lat: pRes.lat, lng: pRes.lng });

    const dRes = await resolveSingle(norm.dropoffAdhocAddress);
    if (dRes.failed) failedSet.add(dRes.failed);
    dropoffCoords.push({ lat: dRes.lat, lng: dRes.lng });
  }

  const failedAddresses = Array.from(failedSet);
  return {
    pickupCoords,
    dropoffCoords,
    failedAddresses,
    geocodingWarning: failedAddresses.length > 0 ? GEOCODING_FAILED_WARNING : null,
  };
}

/**
 * Returns the best matching non-exclusion availability slot for a ride on a specific date/window.
 */
export function findMatchingAvailabilitySlotForRide(
  student: Pick<StudentDto, 'availabilities'>,
  date: string,
  startMin: number,
  endMin: number,
): AvailabilitySlotDto | null {
  const weekdayNum = getWeekdayNumber(date);
  const specific = student.availabilities.filter(
    (a) => !a.isExclusion && a.specificDate === date,
  );
  const weekly = student.availabilities.filter(
    (a) => !a.isExclusion && a.specificDate === null && a.dayOfWeek === weekdayNum,
  );
  const candidates = [...specific, ...weekly];
  if (candidates.length === 0) return null;

  const exactFit = candidates.find(
    (a) => startMin >= timeToMinutes(a.startTime) && endMin <= timeToMinutes(a.endTime),
  );
  if (exactFit) return exactFit;

  const overlapFit = candidates.find(
    (a) => timeToMinutes(a.startTime) < endMin && startMin < timeToMinutes(a.endTime),
  );
  return overlapFit ?? candidates[0] ?? null;
}

function buildStudentHomeEndpoint(student: StudentDto): ResolvedAvailabilityEndpoint {
  const homeAddr = formatAddress({
    street: student.homeStreet,
    postalCode: student.homePostalCode,
    city: student.homeCity,
  });
  const savedHome = student.savedLocations?.find((l) => l.isDefaultHome);
  return {
    kind: 'home',
    lessonLocationType: 'home',
    locationId: savedHome?.id ?? null,
    category: 'home',
    realLabel: `Wohnort ${student.fullName}`,
    realAddress: homeAddr,
    postalCode: student.homePostalCode || savedHome?.postalCode || undefined,
    lat: student.homeLat ?? savedHome?.latitude ?? null,
    lng: student.homeLng ?? savedHome?.longitude ?? null,
    isFlexible: false,
  };
}

function resolveSavedStudentLocation(
  locationId: string | null | undefined,
  student: StudentDto,
): ResolvedAvailabilityEndpoint {
  const saved = locationId
    ? student.savedLocations?.find((l) => l.id === locationId)
    : student.savedLocations?.find((l) => l.isDefaultHome);
  if (!saved || saved.isDefaultHome) {
    return buildStudentHomeEndpoint(student);
  }
  const addr = formatAddress({
    street: saved.street,
    postalCode: saved.postalCode,
    city: saved.city,
  });
  const lessonLocationType: LessonLocationType =
    saved.locationCategory === 'transit_hub' ? 'meeting_point' : 'custom';
  return {
    kind: 'student_saved',
    lessonLocationType,
    locationId: saved.id,
    category: saved.locationCategory,
    realLabel: saved.label.trim() || STUDENT_LOCATION_CATEGORY_ANON_LABELS[saved.locationCategory],
    realAddress: addr,
    postalCode: saved.postalCode || undefined,
    lat: saved.latitude ?? null,
    lng: saved.longitude ?? null,
    isFlexible: false,
  };
}

function resolveBranchEndpoint(
  branchId: string | null | undefined,
  branches: BranchDto[],
  student: StudentDto,
): ResolvedAvailabilityEndpoint | null {
  const b = branchId
    ? branches.find((item) => item.id === branchId)
    : student.defaultBranchId
      ? branches.find((item) => item.id === student.defaultBranchId)
      : undefined;
  if (!b) return null;
  return {
    kind: 'branch',
    lessonLocationType: 'branch',
    locationId: b.id,
    category: 'custom',
    realLabel: b.name,
    realAddress: formatAddress({ street: b.street, postalCode: b.postalCode, city: b.city }),
    postalCode: b.postalCode || undefined,
    lat: b.lat ?? null,
    lng: b.lng ?? null,
    isFlexible: false,
  };
}

function resolveSpecialLocationEndpoint(
  specialId: string | null | undefined,
  specialLocations: SpecialLocationDto[],
): ResolvedAvailabilityEndpoint | null {
  if (!specialId) return null;
  const sp = specialLocations.find((item) => item.id === specialId);
  if (!sp) return null;
  return {
    kind: 'special_location',
    lessonLocationType: 'meeting_point',
    locationId: sp.id,
    category: sp.locationCategory,
    realLabel: sp.label,
    realAddress: formatAddress({ street: sp.street, postalCode: sp.postalCode, city: sp.city }),
    postalCode: sp.postalCode || undefined,
    lat: sp.latitude ?? null,
    lng: sp.longitude ?? null,
    isFlexible: false,
  };
}

function resolveAdhocEndpoint(
  address: string | null | undefined,
  lat: number | null | undefined,
  lng: number | null | undefined,
): ResolvedAvailabilityEndpoint | null {
  const clean = address?.trim();
  if (!clean) return null;
  const parsed = parseSingleLineAddress(clean);
  return {
    kind: 'adhoc',
    lessonLocationType: 'custom',
    locationId: null,
    category: 'custom',
    realLabel: clean,
    realAddress: clean,
    postalCode: parsed.postalCode || undefined,
    lat: typeof lat === 'number' ? lat : null,
    lng: typeof lng === 'number' ? lng : null,
    isFlexible: false,
  };
}

/**
 * Resolves explicit pickup & dropoff endpoints for a student availability slot,
 * falling back cleanly to student home or `same_as_pickup`.
 */
export function resolveAvailabilityLocationEndpoints(params: {
  slot: AvailabilitySlotDto;
  student: StudentDto;
  branches: BranchDto[];
  specialLocations?: SpecialLocationDto[];
}): {
  pickup: ResolvedAvailabilityEndpoint;
  dropoff: ResolvedAvailabilityEndpoint;
} {
  const { slot, student, branches } = params;
  const specials = params.specialLocations ?? [];
  const home = buildStudentHomeEndpoint(student);

  const pickupAdhocAddr = slot.pickupAdhocAddress?.trim() || slot.pickupOverrideAddress?.trim() || null;
  const pickupAdhocLat = slot.pickupAdhocLat ?? slot.pickupOverrideLat ?? null;
  const pickupAdhocLng = slot.pickupAdhocLng ?? slot.pickupOverrideLng ?? null;
  const effectivePickupType: AvailabilityPickupLocationType =
    slot.pickupLocationType ?? (pickupAdhocAddr ? 'custom_adhoc' : 'student_location');

  let pickup: ResolvedAvailabilityEndpoint = home;
  if (effectivePickupType === 'student_location') {
    pickup = resolveSavedStudentLocation(slot.pickupLocationId, student);
  } else if (effectivePickupType === 'branch') {
    pickup = resolveBranchEndpoint(slot.pickupLocationId, branches, student) ?? home;
  } else if (effectivePickupType === 'special_location') {
    pickup = resolveSpecialLocationEndpoint(slot.pickupLocationId, specials) ?? home;
  } else if (effectivePickupType === 'custom_adhoc') {
    pickup = resolveAdhocEndpoint(pickupAdhocAddr, pickupAdhocLat, pickupAdhocLng) ?? home;
  }

  const effectiveDropoffType: AvailabilityDropoffLocationType =
    slot.dropoffLocationType ?? 'same_as_pickup';

  let dropoff: ResolvedAvailabilityEndpoint = { ...pickup };
  if (effectiveDropoffType === 'flexible') {
    dropoff = {
      kind: 'flexible',
      lessonLocationType: 'home',
      locationId: null,
      category: 'custom',
      realLabel: 'Flexibel / nach Absprache',
      realAddress: '',
      lat: null,
      lng: null,
      isFlexible: true,
    };
  } else if (effectiveDropoffType === 'student_location') {
    dropoff = resolveSavedStudentLocation(slot.dropoffLocationId, student);
  } else if (effectiveDropoffType === 'branch') {
    dropoff = resolveBranchEndpoint(slot.dropoffLocationId, branches, student) ?? pickup;
  } else if (effectiveDropoffType === 'special_location') {
    dropoff = resolveSpecialLocationEndpoint(slot.dropoffLocationId, specials) ?? pickup;
  } else if (effectiveDropoffType === 'custom_adhoc') {
    dropoff =
      resolveAdhocEndpoint(
        slot.dropoffAdhocAddress,
        slot.dropoffAdhocLat,
        slot.dropoffAdhocLng,
      ) ?? pickup;
  }

  return { pickup, dropoff };
}

export function endpointToLocationDescriptor(
  endpoint: ResolvedAvailabilityEndpoint,
): LocationDescriptor {
  return {
    label: endpoint.realLabel,
    addressText: endpoint.realAddress,
    postalCode: endpoint.postalCode,
    lat: endpoint.lat,
    lng: endpoint.lng,
  };
}
