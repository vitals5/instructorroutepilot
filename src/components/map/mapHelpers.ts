import { formatSingleLineAddress } from '../../domain/address';
import { timeToMinutes } from '../../domain/dateUtils';
import { isRideActiveStatus } from '../../domain/trainingRules';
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
  deadheadFromCoords: LatLng | null;
  deadheadFromLabel: string;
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

export interface MapLegendItem {
  index: number;
  lesson: PlannedRideDto;
  studentName: string;
  isProposed: boolean;
  isLocalized: boolean;
  isVisible: boolean;
  isSimulated: boolean;
  deadheadFromLabel: string;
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
  visibleLocalizedItems: MapStopItem[];
  allLegendItems: MapLegendItem[];
  activeSimulationItem: MapStopItem | null;
  unmappedLessons: UnmappedLessonInfo[];
  missingAddressesToGeocode: string[];
}

export function normalizeAddressKey(raw: string): string {
  return raw.trim().toLowerCase().replace(/\s+/g, ' ');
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
    return formatSingleLineAddress({
      street: student.homeStreet,
      postalCode: student.homePostalCode,
      city: student.homeCity,
    });
  }
  if (type === 'branch' && branch) {
    return formatSingleLineAddress({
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
  hiddenLessonIds?: Iterable<string>;
  simulatedLessonId?: string | null;
}): MapStopDataResult {
  const geocodedMap = params.geocodedMap ?? {};
  const proposedSet = new Set(params.proposedLessonIds ?? []);
  const hiddenSet = new Set(params.hiddenLessonIds ?? []);

  const sortedDayLessons = params.dayLessons
    .filter((l) => isRideActiveStatus(l.status))
    .slice()
    .sort((a, b) => timeToMinutes(a.startTime) - timeToMinutes(b.startTime));

  const activeSimulationId =
    params.simulatedLessonId &&
    sortedDayLessons.some((l) => l.id === params.simulatedLessonId)
      ? params.simulatedLessonId
      : null;

  const activeBranchKeys = new Set(
    params.branches
      .filter((b) => b.isActive && b.lat !== null && b.lng !== null)
      .map((b) => coordKey({ lat: b.lat!, lng: b.lng! })),
  );

  const defBranch =
    params.branches.find((b) => b.isDefaultStart && b.isActive) ??
    params.branches.find((b) => b.isActive);
  let prevLoc: LatLng | null =
    defBranch && defBranch.lat !== null && defBranch.lng !== null
      ? { lat: defBranch.lat, lng: defBranch.lng }
      : null;
  let prevLabel = defBranch?.name || 'Startpunkt';

  const missingAddrMap = new Map<string, string>();
  const localizedItems: MapStopItem[] = [];
  const allLegendItems: MapLegendItem[] = [];
  const unmappedLessons: UnmappedLessonInfo[] = [];

  sortedDayLessons.forEach((lesson, idx) => {
    const index = idx + 1;
    const student = params.students.find((s) => s.id === lesson.studentId);
    const branch = lesson.branchId
      ? params.branches.find((b) => b.id === lesson.branchId)
      : undefined;
    const studentName = student?.fullName ?? 'Fahrschüler';
    const isProposed = proposedSet.has(lesson.id);
    const isSimulated = activeSimulationId === lesson.id;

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

    const deadheadOriginCoords = prevLoc;
    const deadheadOriginLabel = prevLabel;
    const markerCoords = pCoords ?? dCoords;

    if (!markerCoords) {
      unmappedLessons.push({
        index,
        lesson,
        studentName,
        address: pickupAddr || dropoffAddr,
      });
      allLegendItems.push({
        index,
        lesson,
        studentName,
        isProposed,
        isLocalized: false,
        isVisible: false,
        isSimulated,
        deadheadFromLabel: deadheadOriginLabel,
      });
      return;
    }

    const item: MapStopItem = {
      index,
      lesson,
      studentName,
      isProposed,
      pickupCoords: markerCoords,
      dropoffCoords: dCoords,
      usedDropoffAsMarker: !pCoords && Boolean(dCoords),
      deadheadFromCoords: deadheadOriginCoords,
      deadheadFromLabel: deadheadOriginLabel,
    };
    localizedItems.push(item);

    const isVisible = activeSimulationId
      ? isSimulated
      : !hiddenSet.has(lesson.id);

    allLegendItems.push({
      index,
      lesson,
      studentName,
      isProposed,
      isLocalized: true,
      isVisible,
      isSimulated,
      deadheadFromLabel: deadheadOriginLabel,
    });

    prevLoc = dCoords ?? markerCoords;
    prevLabel =
      lesson.dropoffLabel?.trim() ||
      (lesson.dropoffType === 'home'
        ? `Wohnort ${studentName}`
        : branch?.name || studentName);
  });

  const visibleLocalizedItems = activeSimulationId
    ? localizedItems.filter((i) => i.lesson.id === activeSimulationId)
    : localizedItems.filter((i) => !hiddenSet.has(i.lesson.id));

  const groupMap = new Map<string, MapStopItem[]>();
  for (const item of visibleLocalizedItems) {
    const k = coordKey(item.pickupCoords);
    const arr = groupMap.get(k) ?? [];
    arr.push(item);
    groupMap.set(k, arr);
  }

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

  const activeSimulationItem = activeSimulationId
    ? localizedItems.find((i) => i.lesson.id === activeSimulationId) ?? null
    : null;

  return {
    sortedDayLessons,
    groups,
    localizedItems,
    visibleLocalizedItems,
    allLegendItems,
    activeSimulationItem,
    unmappedLessons,
    missingAddressesToGeocode: Array.from(missingAddrMap.values()),
  };
}
