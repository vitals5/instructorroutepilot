import { timeToMinutes } from '../../domain/dateUtils';
import { coordKey, type LatLng } from '../../services/routing';
import type {
  BranchDto,
  PlannedRideDto,
  StudentDto,
} from '../../types/api';

export interface MapStopItem {
  index: number;
  lesson: PlannedRideDto;
  studentName: string;
  isProposed: boolean;
  pickupCoords: LatLng;
  dropoffCoords: LatLng | null;
  usedDropoffAsMarker: boolean;
}

export interface MapStopGroup {
  key: string;
  coords: LatLng;
  items: MapStopItem[];
  label: string;
  transmissionMode: 'manual' | 'automatic' | 'mixed';
  hasProposed: boolean;
  hasExisting: boolean;
  overlapsBranch: boolean;
}

export interface UnmappedLessonInfo {
  index: number;
  lesson: PlannedRideDto;
  studentName: string;
  address: string;
}

export interface MapStopDataResult {
  sortedDayLessons: PlannedRideDto[];
  groups: MapStopGroup[];
  localizedItems: MapStopItem[];
  unmappedLessons: UnmappedLessonInfo[];
  missingAddressesToGeocode: string[];
}

export function normalizeAddressKey(raw: string): string {
  return raw.trim().toLowerCase().replace(/\s+/g, ' ');
}

function joinAddress(parts: { street: string; postalCode: string; city: string }): string {
  const cityLine = [parts.postalCode.trim(), parts.city.trim()]
    .filter(Boolean)
    .join(' ');
  return [parts.street.trim(), cityLine].filter(Boolean).join(', ');
}

export function getFallbackAddressForEndpoint(
  type: PlannedRideDto['pickupType'],
  explicitAddress: string,
  student: StudentDto | undefined,
  branch: BranchDto | undefined,
): string {
  if (explicitAddress.trim()) {
    return explicitAddress.trim();
  }
  if (type === 'home' && student) {
    return joinAddress({
      street: student.homeStreet,
      postalCode: student.homePostalCode,
      city: student.homeCity,
    });
  }
  if (type === 'branch' && branch) {
    return joinAddress({
      street: branch.street,
      postalCode: branch.postalCode,
      city: branch.city,
    });
  }
  return '';
}

export function resolveEndpointCoords(
  lat: number | null,
  lng: number | null,
  type: PlannedRideDto['pickupType'],
  explicitAddress: string,
  student: StudentDto | undefined,
  branch: BranchDto | undefined,
  geocodedMap: Record<string, LatLng>,
): LatLng | null {
  if (
    typeof lat === 'number' &&
    typeof lng === 'number' &&
    Number.isFinite(lat) &&
    Number.isFinite(lng)
  ) {
    return { lat, lng };
  }
  if (type === 'home' && student && student.homeLat !== null && student.homeLng !== null) {
    return { lat: student.homeLat, lng: student.homeLng };
  }
  if (type === 'branch' && branch && branch.lat !== null && branch.lng !== null) {
    return { lat: branch.lat, lng: branch.lng };
  }
  const fallbackAddr = getFallbackAddressForEndpoint(type, explicitAddress, student, branch);
  if (fallbackAddr) {
    const key = normalizeAddressKey(fallbackAddr);
    if (geocodedMap[key]) {
      return geocodedMap[key];
    }
  }
  return null;
}

export function buildMapStopData(params: {
  dayLessons: PlannedRideDto[];
  branches: BranchDto[];
  students: StudentDto[];
  geocodedMap?: Record<string, LatLng>;
  proposedLessonIds?: string[];
}): MapStopDataResult {
  const geocodedMap = params.geocodedMap ?? {};
  const proposedSet = new Set(params.proposedLessonIds ?? []);

  const sortedDayLessons = params.dayLessons
    .filter((l) => l.status !== 'cancelled')
    .slice()
    .sort((a, b) => timeToMinutes(a.startTime) - timeToMinutes(b.startTime));

  const activeBranchKeys = new Set(
    params.branches
      .filter((b) => b.isActive && b.lat !== null && b.lng !== null)
      .map((b) => coordKey({ lat: b.lat!, lng: b.lng! })),
  );

  const missingAddrMap = new Map<string, string>();
  const localizedItems: MapStopItem[] = [];
  const unmappedLessons: UnmappedLessonInfo[] = [];
  const groupMap = new Map<string, MapStopItem[]>();

  sortedDayLessons.forEach((lesson, idx) => {
    const index = idx + 1;
    const student = params.students.find((s) => s.id === lesson.studentId);
    const branch = lesson.branchId
      ? params.branches.find((b) => b.id === lesson.branchId)
      : undefined;
    const studentName = student?.fullName ?? 'Fahrschüler';

    const pCoords = resolveEndpointCoords(
      lesson.pickupLat,
      lesson.pickupLng,
      lesson.pickupType,
      lesson.pickupAddress,
      student,
      branch,
      geocodedMap,
    );
    const dCoords = resolveEndpointCoords(
      lesson.dropoffLat,
      lesson.dropoffLng,
      lesson.dropoffType,
      lesson.dropoffAddress,
      student,
      branch,
      geocodedMap,
    );

    const pickupAddr = getFallbackAddressForEndpoint(
      lesson.pickupType,
      lesson.pickupAddress,
      student,
      branch,
    );
    const dropoffAddr = getFallbackAddressForEndpoint(
      lesson.dropoffType,
      lesson.dropoffAddress,
      student,
      branch,
    );

    if (!pCoords && pickupAddr) {
      const k = normalizeAddressKey(pickupAddr);
      if (!missingAddrMap.has(k)) missingAddrMap.set(k, pickupAddr);
    }
    if (!dCoords && dropoffAddr) {
      const k = normalizeAddressKey(dropoffAddr);
      if (!missingAddrMap.has(k)) missingAddrMap.set(k, dropoffAddr);
    }

    const markerCoords = pCoords ?? dCoords;
    if (!markerCoords) {
      unmappedLessons.push({
        index,
        lesson,
        studentName,
        address: pickupAddr || dropoffAddr,
      });
      return;
    }

    const item: MapStopItem = {
      index,
      lesson,
      studentName,
      isProposed: proposedSet.has(lesson.id),
      pickupCoords: markerCoords,
      dropoffCoords: dCoords,
      usedDropoffAsMarker: !pCoords && Boolean(dCoords),
    };
    localizedItems.push(item);

    const k = coordKey(markerCoords);
    const arr = groupMap.get(k) ?? [];
    arr.push(item);
    groupMap.set(k, arr);
  });

  const groups: MapStopGroup[] = [];
  for (const [key, items] of groupMap.entries()) {
    const hasManual = items.some((i) => i.lesson.transmission === 'manual');
    const hasAutomatic = items.some((i) => i.lesson.transmission === 'automatic');
    const transmissionMode: MapStopGroup['transmissionMode'] =
      hasManual && hasAutomatic
        ? 'mixed'
        : hasManual
          ? 'manual'
          : 'automatic';

    groups.push({
      key,
      coords: items[0].pickupCoords,
      items,
      label: items.map((i) => i.index).join(', '),
      transmissionMode,
      hasProposed: items.some((i) => i.isProposed),
      hasExisting: items.some((i) => !i.isProposed),
      overlapsBranch: activeBranchKeys.has(key),
    });
  }

  return {
    sortedDayLessons,
    groups,
    localizedItems,
    unmappedLessons,
    missingAddressesToGeocode: Array.from(missingAddrMap.values()),
  };
}
