import type {
  AvailabilityDropoffLocationType,
  AvailabilityPickupLocationType,
  AvailabilitySlotDto,
  BranchDto,
  SpecialLocationCategory,
  SpecialLocationDto,
  StudentLocationCategory,
  StudentSavedLocationDto,
} from '../types/api';
import { formatSingleLineAddress } from './address';

export const GEOCODING_FAILED_WARNING_TEXT =
  'Adresse konnte auf der Karte nicht eindeutig gefunden werden – bitte Straße/PLZ prüfen';

export const STUDENT_LOCATION_CATEGORY_LABELS: Record<StudentLocationCategory, string> = {
  home: 'Wohnort',
  school: 'Schule / Berufsschule',
  work: 'Arbeitsplatz',
  transit_hub: 'Bahnhof / Treffpunkt',
  custom: 'Sonstiger Ort',
};

export const SPECIAL_LOCATION_CATEGORY_LABELS: Record<SpecialLocationCategory, string> = {
  meeting_point: 'Treffpunkt',
  transit_hub: 'Bahnhof / Pendlerparkplatz',
  exam_center: 'Prüfstelle',
  practice_area: 'Übungsplatz',
  custom: 'Sonderort',
};

export interface GeoPoint {
  lat: number;
  lng: number;
}

export type MinimalBranchLocation = Pick<
  BranchDto,
  'id' | 'name' | 'street' | 'postalCode' | 'city' | 'lat' | 'lng'
>;

export interface ResolvedSlotLocationDisplay {
  pickupLabel: string;
  pickupAddress: string;
  pickupCoords: GeoPoint | null;
  dropoffLabel: string;
  dropoffAddress: string;
  dropoffCoords: GeoPoint | null;
  isOneWay: boolean;
  isFlexibleDropoff: boolean;
  hasMissingCoords: boolean;
}

export interface QuickRouteChip {
  id: string;
  label: string;
  pickupLocationType: AvailabilityPickupLocationType;
  pickupLocationId: string | null;
  dropoffLocationType: AvailabilityDropoffLocationType;
  dropoffLocationId: string | null;
}

/**
 * Formats a saved or special location address into a single display line.
 */
export function formatSavedLocationAddress(loc: {
  street: string;
  postalCode: string;
  city: string;
}): string {
  return formatSingleLineAddress(loc);
}

/**
 * Estimates road driving minutes between two WGS84 coordinates using Haversine distance
 * with a realistic urban/rural detour factor (1.32x) and 36 km/h average speed.
 */
export function estimateHaversineMinutes(a: GeoPoint, b: GeoPoint): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const rKm = 6371;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const lat1 = toRad(a.lat);
  const lat2 = toRad(b.lat);
  const sinDLat = Math.sin(dLat / 2);
  const sinDLng = Math.sin(dLng / 2);
  const h =
    sinDLat * sinDLat + Math.cos(lat1) * Math.cos(lat2) * sinDLng * sinDLng;
  const c = 2 * Math.atan2(Math.sqrt(h), Math.sqrt(Math.max(0, 1 - h)));
  const straightKm = rKm * c;
  if (straightKm <= 0.08) return 0;
  const estimatedRoadKm = straightKm * 1.32;
  return Math.max(1, Math.round((estimatedRoadKm / 36) * 60));
}

function normalizeText(value: string | null | undefined): string {
  return (value ?? '').trim().toLowerCase().replace(/\s+/g, ' ');
}

/**
 * Returns true when pickup and dropoff describe different physical locations.
 */
export function isOneWayRide(ride: {
  pickupLabel?: string | null;
  pickupAddress?: string | null;
  dropoffLabel?: string | null;
  dropoffAddress?: string | null;
}): boolean {
  const pAddr = normalizeText(ride.pickupAddress);
  const dAddr = normalizeText(ride.dropoffAddress);
  if (pAddr && dAddr && pAddr !== dAddr) {
    return true;
  }
  const pLabel = normalizeText(ride.pickupLabel);
  const dLabel = normalizeText(ride.dropoffLabel);
  return Boolean(pLabel && dLabel && pLabel !== dLabel);
}

/**
 * Builds a concise badge label describing a one-way route.
 */
export function formatOneWayRouteBadge(pickupLabel: string, dropoffLabel: string): string {
  const p = pickupLabel.trim() || 'Start';
  const d = dropoffLabel.trim() || 'Ziel';
  return `${p} → ${d}`;
}

function toGeoPoint(
  lat: number | null | undefined,
  lng: number | null | undefined,
): GeoPoint | null {
  if (typeof lat === 'number' && Number.isFinite(lat) && typeof lng === 'number' && Number.isFinite(lng)) {
    return { lat, lng };
  }
  return null;
}

/**
 * Resolves user-facing pickup and dropoff metadata for an availability time window.
 */
export function resolveSlotLocationsForDisplay(
  slot: AvailabilitySlotDto,
  deps: {
    homeAddress: string;
    homeCoords?: GeoPoint | null;
    savedLocations: StudentSavedLocationDto[];
    branches: MinimalBranchLocation[];
    specialLocations: SpecialLocationDto[];
  },
): ResolvedSlotLocationDisplay {
  const defaultHome =
    deps.savedLocations.find((l) => l.isDefaultHome) ??
    deps.savedLocations.find((l) => l.locationCategory === 'home') ??
    null;

  const homeLabel = defaultHome?.label.trim() || 'Wohnort';
  const homeAddress =
    (defaultHome ? formatSavedLocationAddress(defaultHome) : '') || deps.homeAddress.trim();
  const homeCoords =
    (defaultHome ? toGeoPoint(defaultHome.latitude, defaultHome.longitude) : null) ??
    deps.homeCoords ??
    null;

  const resolveBySelection = (
    locType: AvailabilityPickupLocationType | AvailabilityDropoffLocationType,
    locId: string | null | undefined,
    adhocAddress: string | null | undefined,
    adhocLat: number | null | undefined,
    adhocLng: number | null | undefined,
  ): { label: string; address: string; coords: GeoPoint | null } => {
    if (locType === 'student_location') {
      const saved = locId ? deps.savedLocations.find((l) => l.id === locId) : defaultHome;
      if (saved) {
        return {
          label: saved.label,
          address: formatSavedLocationAddress(saved),
          coords: toGeoPoint(saved.latitude, saved.longitude),
        };
      }
      return { label: homeLabel, address: homeAddress, coords: homeCoords };
    }
    if (locType === 'branch') {
      const b = locId ? deps.branches.find((x) => x.id === locId) : undefined;
      if (b) {
        return {
          label: b.name,
          address: formatSavedLocationAddress(b),
          coords: toGeoPoint(b.lat, b.lng),
        };
      }
      return { label: 'Filiale', address: '', coords: null };
    }
    if (locType === 'special_location') {
      const sl = locId ? deps.specialLocations.find((x) => x.id === locId) : undefined;
      if (sl) {
        return {
          label: sl.label,
          address: formatSavedLocationAddress(sl),
          coords: toGeoPoint(sl.latitude, sl.longitude),
        };
      }
      return { label: 'Sonder-Treffpunkt', address: '', coords: null };
    }
    if (locType === 'custom_adhoc') {
      const addr = (adhocAddress ?? '').trim();
      return {
        label: addr ? 'Sonderadresse' : 'Ad-hoc-Adresse',
        address: addr,
        coords: toGeoPoint(adhocLat, adhocLng),
      };
    }
    return { label: homeLabel, address: homeAddress, coords: homeCoords };
  };

  const pickupType: AvailabilityPickupLocationType =
    slot.pickupLocationType ??
    (slot.pickupOverrideAddress?.trim() ? 'custom_adhoc' : 'student_location');
  const pickupAdhocAddr = slot.pickupAdhocAddress ?? slot.pickupOverrideAddress ?? null;
  const pickupAdhocLat = slot.pickupAdhocLat ?? slot.pickupOverrideLat ?? null;
  const pickupAdhocLng = slot.pickupAdhocLng ?? slot.pickupOverrideLng ?? null;

  const pickup = resolveBySelection(
    pickupType,
    slot.pickupLocationId,
    pickupAdhocAddr,
    pickupAdhocLat,
    pickupAdhocLng,
  );

  const dropoffType: AvailabilityDropoffLocationType =
    slot.dropoffLocationType ?? 'same_as_pickup';

  if (dropoffType === 'same_as_pickup') {
    return {
      pickupLabel: pickup.label,
      pickupAddress: pickup.address,
      pickupCoords: pickup.coords,
      dropoffLabel: pickup.label,
      dropoffAddress: pickup.address,
      dropoffCoords: pickup.coords,
      isOneWay: false,
      isFlexibleDropoff: false,
      hasMissingCoords: !pickup.coords,
    };
  }

  if (dropoffType === 'flexible') {
    return {
      pickupLabel: pickup.label,
      pickupAddress: pickup.address,
      pickupCoords: pickup.coords,
      dropoffLabel: 'Flexibel (KI-Optimierung)',
      dropoffAddress: '',
      dropoffCoords: null,
      isOneWay: true,
      isFlexibleDropoff: true,
      hasMissingCoords: !pickup.coords,
    };
  }

  const dropoff = resolveBySelection(
    dropoffType,
    slot.dropoffLocationId,
    slot.dropoffAdhocAddress,
    slot.dropoffAdhocLat,
    slot.dropoffAdhocLng,
  );

  const oneWay =
    pickupType !== dropoffType ||
    (slot.pickupLocationId ?? null) !== (slot.dropoffLocationId ?? null) ||
    isOneWayRide({
      pickupLabel: pickup.label,
      pickupAddress: pickup.address,
      dropoffLabel: dropoff.label,
      dropoffAddress: dropoff.address,
    });

  return {
    pickupLabel: pickup.label,
    pickupAddress: pickup.address,
    pickupCoords: pickup.coords,
    dropoffLabel: dropoff.label,
    dropoffAddress: dropoff.address,
    dropoffCoords: dropoff.coords,
    isOneWay: oneWay,
    isFlexibleDropoff: false,
    hasMissingCoords: !pickup.coords || !dropoff.coords,
  };
}

/**
 * Generates up to 6 fast 1-click route combination chips for student availability windows.
 */
export function buildQuickRouteChips(
  savedLocations: StudentSavedLocationDto[],
  branches: MinimalBranchLocation[],
  specialLocations: SpecialLocationDto[],
): QuickRouteChip[] {
  const defaultHome =
    savedLocations.find((l) => l.isDefaultHome) ??
    savedLocations.find((l) => l.locationCategory === 'home') ??
    null;
  const homeId = defaultHome?.id ?? null;

  const chips: QuickRouteChip[] = [
    {
      id: 'home-to-home',
      label: 'Wohnort → Wohnort',
      pickupLocationType: 'student_location',
      pickupLocationId: homeId,
      dropoffLocationType: 'same_as_pickup',
      dropoffLocationId: null,
    },
  ];

  const nonHomeSaved = savedLocations.filter(
    (l) => !l.isDefaultHome && l.id !== homeId,
  );

  for (const loc of nonHomeSaved) {
    if (chips.length >= 5) break;
    chips.push({
      id: `loc-${loc.id}-to-home`,
      label: `${loc.label} → Wohnort`,
      pickupLocationType: 'student_location',
      pickupLocationId: loc.id,
      dropoffLocationType: 'student_location',
      dropoffLocationId: homeId,
    });
    if (chips.length >= 5) break;
    chips.push({
      id: `home-to-loc-${loc.id}`,
      label: `Wohnort → ${loc.label}`,
      pickupLocationType: 'student_location',
      pickupLocationId: homeId,
      dropoffLocationType: 'student_location',
      dropoffLocationId: loc.id,
    });
  }

  if (chips.length < 5) {
    const firstSpecial = specialLocations.find((s) => s.isActive);
    if (firstSpecial) {
      chips.push({
        id: `special-${firstSpecial.id}-to-home`,
        label: `${firstSpecial.label} → Wohnort`,
        pickupLocationType: 'special_location',
        pickupLocationId: firstSpecial.id,
        dropoffLocationType: 'student_location',
        dropoffLocationId: homeId,
      });
    } else if (branches[0]) {
      chips.push({
        id: `branch-${branches[0].id}-to-home`,
        label: `${branches[0].name} → Wohnort`,
        pickupLocationType: 'branch',
        pickupLocationId: branches[0].id,
        dropoffLocationType: 'student_location',
        dropoffLocationId: homeId,
      });
    }
  }

  chips.push({
    id: 'home-to-flexible',
    label: 'Wohnort → Flexibel',
    pickupLocationType: 'student_location',
    pickupLocationId: homeId,
    dropoffLocationType: 'flexible',
    dropoffLocationId: null,
  });

  return chips.slice(0, 6);
}
