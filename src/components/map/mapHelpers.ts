import { formatSingleLineAddress } from '../../domain/address';
import { timeToMinutes } from '../../domain/dateUtils';
import { isRideActiveStatus } from '../../domain/trainingRules';
import { coordKey, type LatLng } from '../../services/routing';
import type {
  BranchDto,
  InstructorProfileDto,
  PlannedRideDto,
  StudentDto,
  VehicleDto,
} from '../../types/api';

export const MAP_VEHICLE_PALETTE = [
  '#0f766e',
  '#2563eb',
  '#7c3aed',
  '#e11d48',
  '#059669',
  '#0284c7',
  '#c026d3',
  '#ea580c',
] as const;

const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;

export interface MapVehicleLegendEntry {
  key: string;
  label: string;
  sublabel: string;
  color: string;
  rideCount: number;
  transmission: PlannedRideDto['transmission'];
}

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
  vehicleKey: string;
  vehicleColor: string;
  vehicleDisplayLabel: string;
  transmissionLabel: string;
}

export interface MapStopGroup {
  key: string;
  coords: LatLng;
  items: MapStopItem[];
  label: string;
  transmissionMode: 'manual' | 'automatic' | 'mixed';
  colors: string[];
  backgroundStyle: string;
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
  vehicleKey: string;
  vehicleColor: string;
  vehicleDisplayLabel: string;
  transmissionLabel: string;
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
  vehicleLegend: MapVehicleLegendEntry[];
  activeSimulationItem: MapStopItem | null;
  unmappedLessons: UnmappedLessonInfo[];
  missingAddressesToGeocode: string[];
  dayStartSource: 'instructor_home' | 'secondary_branch' | 'vehicle_branch' | 'default_branch';
  instructorHomeCoords: LatLng | null;
}

export function formatTransmissionLabel(
  transmission: PlannedRideDto['transmission'],
  vehicle?: VehicleDto,
  hasSecondary?: boolean,
): string {
  if (hasSecondary || transmission === 'mixed') return 'Gespann';
  if (vehicle?.vehicleType === 'motorcycle') return 'Motorrad';
  if (vehicle?.vehicleType === 'trailer' || transmission === 'none') return 'Ohne Getriebe';
  if (transmission === 'automatic') return 'Automatik';
  return 'Schalter';
}

export function buildGroupBackgroundStyle(colors: string[]): string {
  if (colors.length === 0) return MAP_VEHICLE_PALETTE[0];
  if (colors.length === 1) return colors[0];
  const n = colors.length;
  const stops = colors
    .map((c, idx) => `${c} ${Math.round((idx * 100) / n)}% ${Math.round(((idx + 1) * 100) / n)}%`)
    .join(', ');
  return `linear-gradient(135deg, ${stops})`;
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
  vehicles?: VehicleDto[];
  instructorProfile?: InstructorProfileDto | null;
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

  const missingAddrMap = new Map<string, string>();
  const localizedItems: MapStopItem[] = [];
  const allLegendItems: MapLegendItem[] = [];
  const unmappedLessons: UnmappedLessonInfo[] = [];

  // Build per-day vehicle/combination colors dynamically from actual rides on that day
  const vehicleLegendMap = new Map<string, MapVehicleLegendEntry>();
  const usedVehicleColors = new Set<string>();
  const lessonVehicleMeta = new Map<
    string,
    { key: string; color: string; displayLabel: string; transmissionLabel: string }
  >();

  for (const lesson of sortedDayLessons) {
    const primaryVeh = lesson.vehicleId
      ? params.vehicles?.find((v) => v.id === lesson.vehicleId)
      : params.vehicles?.find((v) => v.code && v.code === lesson.vehicleCode);
    const secondaryVeh = lesson.secondaryVehicleId
      ? params.vehicles?.find((v) => v.id === lesson.secondaryVehicleId)
      : lesson.secondaryVehicleCode
        ? params.vehicles?.find((v) => v.code === lesson.secondaryVehicleCode)
        : undefined;

    const primaryKey = lesson.vehicleId || lesson.vehicleCode || lesson.transmission;
    const secondaryKey = lesson.secondaryVehicleId || lesson.secondaryVehicleCode || '';
    const comboKey = secondaryKey ? `${primaryKey}+${secondaryKey}` : primaryKey;
    const hasSecondary = Boolean(secondaryKey || lesson.secondaryVehicleCode);
    const displayLabel = lesson.secondaryVehicleCode
      ? `${lesson.vehicleCode || primaryVeh?.code || 'Fahrzeug'} + ${lesson.secondaryVehicleCode}`
      : lesson.vehicleCode || primaryVeh?.code || 'Fahrzeug';
    const sublabel = formatTransmissionLabel(lesson.transmission, primaryVeh, hasSecondary);

    let entry = vehicleLegendMap.get(comboKey);
    if (!entry) {
      const normalizedSecColor =
        secondaryVeh?.color && HEX_COLOR_RE.test(secondaryVeh.color)
          ? secondaryVeh.color.toLowerCase()
          : null;
      const normalizedPrimColor =
        primaryVeh?.color && HEX_COLOR_RE.test(primaryVeh.color)
          ? primaryVeh.color.toLowerCase()
          : null;
      const txFallback =
        hasSecondary || lesson.transmission === 'mixed'
          ? '#7c3aed'
          : lesson.transmission === 'automatic'
            ? '#2563eb'
            : lesson.transmission === 'none'
              ? '#475569'
              : '#0f766e';

      let chosenColor: string;
      if (hasSecondary && normalizedSecColor && !usedVehicleColors.has(normalizedSecColor)) {
        chosenColor = normalizedSecColor;
      } else if (normalizedPrimColor && !usedVehicleColors.has(normalizedPrimColor)) {
        chosenColor = normalizedPrimColor;
      } else if (!usedVehicleColors.has(txFallback)) {
        chosenColor = txFallback;
      } else {
        chosenColor =
          MAP_VEHICLE_PALETTE.find((c) => !usedVehicleColors.has(c.toLowerCase())) ??
          MAP_VEHICLE_PALETTE[vehicleLegendMap.size % MAP_VEHICLE_PALETTE.length];
      }
      usedVehicleColors.add(chosenColor.toLowerCase());

      entry = {
        key: comboKey,
        label: displayLabel,
        sublabel,
        color: chosenColor,
        rideCount: 0,
        transmission: lesson.transmission,
      };
      vehicleLegendMap.set(comboKey, entry);
    }

    entry.rideCount += 1;
    lessonVehicleMeta.set(lesson.id, {
      key: entry.key,
      color: entry.color,
      displayLabel: entry.label,
      transmissionLabel: entry.sublabel,
    });
  }

  const instructorHomeAddress = params.instructorProfile
    ? formatSingleLineAddress({
        street: params.instructorProfile.homeStreet,
        postalCode: params.instructorProfile.homePostalCode,
        city: params.instructorProfile.homeCity,
      })
    : '';
  const hasInstructorHome = Boolean(instructorHomeAddress.trim());
  const instructorHomeCoords: LatLng | null = (() => {
    const prof = params.instructorProfile;
    if (!prof) return null;
    if (
      typeof prof.homeLat === 'number' &&
      typeof prof.homeLng === 'number' &&
      Number.isFinite(prof.homeLat) &&
      Number.isFinite(prof.homeLng)
    ) {
      return { lat: prof.homeLat, lng: prof.homeLng };
    }
    if (instructorHomeAddress) {
      return geocodedMap[normalizeAddressKey(instructorHomeAddress)] ?? null;
    }
    return null;
  })();

  const findBranch = (id?: string | null): BranchDto | undefined =>
    id ? params.branches.find((b) => b.id === id) : undefined;
  const defBranch =
    params.branches.find((b) => b.isDefaultStart && b.isActive) ??
    params.branches.find((b) => b.isActive) ??
    params.branches[0];
  const resolveBranchCoords = (b?: BranchDto): LatLng | null => {
    if (!b) return null;
    if (b.lat !== null && b.lng !== null) return { lat: b.lat, lng: b.lng };
    const addr = formatSingleLineAddress({
      street: b.street,
      postalCode: b.postalCode,
      city: b.city,
    });
    if (addr) {
      const cached = geocodedMap[normalizeAddressKey(addr)];
      if (cached) return cached;
      const k = normalizeAddressKey(addr);
      if (!missingAddrMap.has(k)) missingAddrMap.set(k, addr);
    }
    return null;
  };

  const firstLesson = sortedDayLessons[0];
  const firstVehicle = firstLesson?.vehicleId
    ? params.vehicles?.find((v) => v.id === firstLesson.vehicleId)
    : undefined;
  const firstSecondary = firstLesson?.secondaryVehicleId
    ? params.vehicles?.find((v) => v.id === firstLesson.secondaryVehicleId)
    : undefined;

  let dayStartSource: MapStopDataResult['dayStartSource'] = 'default_branch';
  let prevLoc: LatLng | null = null;
  let prevLabel = 'Startpunkt';

  if (firstSecondary && !firstSecondary.usedPrivately) {
    const secBranch = findBranch(firstSecondary.homeBranchId);
    const primBranch = findBranch(firstVehicle?.homeBranchId);
    const chosen = secBranch ?? primBranch ?? defBranch;
    dayStartSource = secBranch
      ? 'secondary_branch'
      : primBranch
        ? 'vehicle_branch'
        : 'default_branch';
    prevLoc = resolveBranchCoords(chosen);
    prevLabel = chosen?.name || 'Depot / Filiale';
  } else if (firstVehicle?.usedPrivately && hasInstructorHome) {
    dayStartSource = 'instructor_home';
    prevLoc = instructorHomeCoords;
    prevLabel = 'Wohnort Fahrlehrer';
    if (!instructorHomeCoords && instructorHomeAddress) {
      const k = normalizeAddressKey(instructorHomeAddress);
      if (!missingAddrMap.has(k)) missingAddrMap.set(k, instructorHomeAddress);
    }
  } else {
    const vehBranch = findBranch(firstVehicle?.homeBranchId);
    const chosen = vehBranch ?? defBranch;
    dayStartSource = vehBranch ? 'vehicle_branch' : 'default_branch';
    prevLoc = resolveBranchCoords(chosen);
    prevLabel = chosen?.name || 'Startpunkt';
  }

  if (
    !instructorHomeCoords &&
    hasInstructorHome &&
    params.vehicles?.some((v) => v.isActive && v.usedPrivately)
  ) {
    const k = normalizeAddressKey(instructorHomeAddress);
    if (!missingAddrMap.has(k)) missingAddrMap.set(k, instructorHomeAddress);
  }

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
    const vMeta = lessonVehicleMeta.get(lesson.id) ?? {
      key: lesson.vehicleId || lesson.vehicleCode || lesson.transmission,
      color: lesson.transmission === 'manual' ? '#0f766e' : '#2563eb',
      displayLabel: lesson.vehicleCode || 'Fahrzeug',
      transmissionLabel: formatTransmissionLabel(lesson.transmission),
    };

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
        vehicleKey: vMeta.key,
        vehicleColor: vMeta.color,
        vehicleDisplayLabel: vMeta.displayLabel,
        transmissionLabel: vMeta.transmissionLabel,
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
      vehicleKey: vMeta.key,
      vehicleColor: vMeta.color,
      vehicleDisplayLabel: vMeta.displayLabel,
      transmissionLabel: vMeta.transmissionLabel,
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
      vehicleKey: vMeta.key,
      vehicleColor: vMeta.color,
      vehicleDisplayLabel: vMeta.displayLabel,
      transmissionLabel: vMeta.transmissionLabel,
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

    const distinctColors: string[] = [];
    for (const it of items) {
      if (!distinctColors.includes(it.vehicleColor)) {
        distinctColors.push(it.vehicleColor);
      }
    }

    groups.push({
      key,
      coords: items[0].pickupCoords,
      items,
      label: items.map((i) => i.index).join(', '),
      transmissionMode,
      colors: distinctColors,
      backgroundStyle: buildGroupBackgroundStyle(distinctColors),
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
    vehicleLegend: Array.from(vehicleLegendMap.values()),
    activeSimulationItem,
    unmappedLessons,
    missingAddressesToGeocode: Array.from(missingAddrMap.values()),
    dayStartSource,
    instructorHomeCoords,
  };
}
