import type {
  BranchDto,
  EndOfDayAnchorType,
  EndOfDayWeight,
  InstructorProfileDto,
  SchoolHolidayPeriodDto,
  StudentDto,
  TrafficEstimateContextType,
  TrafficProfileDto,
  TrafficRegime,
  VehicleDto,
} from '../types.js';
import {
  calculateRealisticTravelTime,
  inferSegmentsFromDistanceDuration,
  type SegmentDurationsSec,
} from './trafficProfiles.js';

export interface LatLng {
  lat: number;
  lng: number;
}

export interface RoadMatrixEntry {
  minutes: number;
  km: number;
}

export type RoadMatrix = Record<string, RoadMatrixEntry>;

export interface TravelEstimate {
  minutes: number;
  km: number;
  method: 'osrm' | 'coordinates' | 'postal' | 'fallback';
}

export interface LocationDescriptor {
  label: string;
  addressText: string;
  postalCode?: string;
  city?: string;
  street?: string;
  lat?: number | null;
  lng?: number | null;
}

export function coordKey(point: LatLng): string {
  return `${point.lat.toFixed(4)},${point.lng.toFixed(4)}`;
}

export function coordPairKey(from: LatLng, to: LatLng): string {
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

function normalizeText(value: string | undefined): string {
  return (value ?? '')
    .toLowerCase()
    .replace(/ß/g, 'ss')
    .replace(/[^a-z0-9]/g, '');
}

function extractPostalCode(text: string): string {
  const match = text.match(/\b(\d{5})\b/);
  return match ? match[1] : '';
}

export function formatAddress(addr: {
  street: string;
  postalCode: string;
  city: string;
}): string {
  const line2 = [addr.postalCode.trim(), addr.city.trim()].filter(Boolean).join(' ');
  return [addr.street.trim(), line2].filter(Boolean).join(', ');
}

export function parseSingleLineAddress(raw: string): {
  street: string;
  postalCode: string;
  city: string;
} {
  const cleaned = raw
    .trim()
    .replace(/[\s,]+(deutschland|germany)\s*$/i, '')
    .replace(/\s+/g, ' ')
    .trim();

  if (!cleaned) {
    return { street: '', postalCode: '', city: '' };
  }

  const plzMatch = /(?:^|[\s,])(\d{5})(?=$|[\s,])/.exec(cleaned);
  if (plzMatch && typeof plzMatch.index === 'number') {
    const digits = plzMatch[1];
    const plzOffset = plzMatch.index + plzMatch[0].indexOf(digits);
    const before = cleaned
      .slice(0, plzOffset)
      .replace(/[\s,]+$/g, '')
      .trim();
    const after = cleaned
      .slice(plzOffset + digits.length)
      .replace(/^[\s,]+/g, '')
      .trim();

    if (before) {
      return {
        street: before,
        postalCode: digits,
        city: after,
      };
    }

    if (after.includes(',')) {
      const parts = after
        .split(',')
        .map((p) => p.trim())
        .filter(Boolean);
      return {
        street: parts.slice(1).join(', '),
        postalCode: digits,
        city: parts[0] ?? '',
      };
    }

    return {
      street: '',
      postalCode: digits,
      city: after,
    };
  }

  if (cleaned.includes(',')) {
    const idx = cleaned.lastIndexOf(',');
    return {
      street: cleaned
        .slice(0, idx)
        .replace(/[\s,]+$/g, '')
        .trim(),
      postalCode: '',
      city: cleaned
        .slice(idx + 1)
        .replace(/^[\s,]+/g, '')
        .trim(),
    };
  }

  return {
    street: cleaned,
    postalCode: '',
    city: '',
  };
}

export function estimateLocationTravel(
  from: LocationDescriptor,
  to: LocationDescriptor,
  roadMatrix?: RoadMatrix,
): TravelEstimate {
  if (
    typeof from.lat === 'number' &&
    typeof from.lng === 'number' &&
    typeof to.lat === 'number' &&
    typeof to.lng === 'number'
  ) {
    const fromPt = { lat: from.lat, lng: from.lng };
    const toPt = { lat: to.lat, lng: to.lng };
    if (coordKey(fromPt) === coordKey(toPt)) {
      return { minutes: 0, km: 0, method: roadMatrix ? 'osrm' : 'coordinates' };
    }
    if (roadMatrix) {
      const entry = roadMatrix[coordPairKey(fromPt, toPt)];
      if (entry) {
        return { minutes: entry.minutes, km: entry.km, method: 'osrm' };
      }
    }
    const res = haversineKm(fromPt, toPt);
    return { minutes: res.minutes, km: res.roadKm, method: 'coordinates' };
  }

  const normFromAddr = normalizeText(from.addressText);
  const normToAddr = normalizeText(to.addressText);
  if (normFromAddr && normFromAddr === normToAddr) {
    return { minutes: 0, km: 0, method: 'postal' };
  }

  const plzA = from.postalCode || extractPostalCode(from.addressText);
  const plzB = to.postalCode || extractPostalCode(to.addressText);

  if (plzA && plzB) {
    if (plzA === plzB) return { minutes: 6, km: 2.2, method: 'postal' };
    if (plzA.slice(0, 4) === plzB.slice(0, 4)) {
      return { minutes: 11, km: 4.8, method: 'postal' };
    }
    if (plzA.slice(0, 3) === plzB.slice(0, 3)) {
      return { minutes: 16, km: 7.5, method: 'postal' };
    }
    return { minutes: 24, km: 13.5, method: 'postal' };
  }

  const cityA = normalizeText(from.city);
  const cityB = normalizeText(to.city);
  if (cityA && cityB && cityA === cityB) {
    return { minutes: 12, km: 5.0, method: 'fallback' };
  }

  return { minutes: 22, km: 12.0, method: 'fallback' };
}

export type RouteSegmentCacheMap = Record<string, SegmentDurationsSec>;

export interface TrafficAwareTravelEstimate extends TravelEstimate {
  baseMinutes: number;
  driveWithTrafficMin: number;
  trafficDelayMin: number;
  fixedBufferMin: number;
  bufferMin: number;
  realTotalMin: number;
  appliedWindowLabel: string;
  trafficRegime: TrafficRegime;
}

export function estimateLocationTravelWithTraffic(params: {
  from: LocationDescriptor;
  to: LocationDescriptor;
  roadMatrix?: RoadMatrix;
  segmentCache?: RouteSegmentCacheMap;
  trafficProfile?: TrafficProfileDto | null;
  holidayPeriods?: SchoolHolidayPeriodDto[];
  departureDate: string;
  departureTime: string;
  contextType?: TrafficEstimateContextType;
  bookedDurationMin?: number;
  isVehicleSwitch?: boolean;
  isBuddyHandover?: boolean;
  includeHandoverBuffer?: boolean;
}): TrafficAwareTravelEstimate {
  const base = estimateLocationTravel(params.from, params.to, params.roadMatrix);
  const profile = params.trafficProfile;

  if (!profile || !profile.isActive || profile.presetKey === 'neutral') {
    return {
      ...base,
      baseMinutes: base.minutes,
      driveWithTrafficMin: base.minutes,
      trafficDelayMin: 0,
      fixedBufferMin: 0,
      bufferMin: 0,
      realTotalMin: base.minutes,
      appliedWindowLabel: 'Neutral (1.0x)',
      trafficRegime: 'NEUTRAL',
    };
  }

  let segments: SegmentDurationsSec | undefined;
  if (
    params.segmentCache &&
    typeof params.from.lat === 'number' &&
    typeof params.from.lng === 'number' &&
    typeof params.to.lat === 'number' &&
    typeof params.to.lng === 'number'
  ) {
    segments =
      params.segmentCache[
        coordPairKey(
          { lat: params.from.lat, lng: params.from.lng },
          { lat: params.to.lat, lng: params.to.lng },
        )
      ];
  }

  if (!segments) {
    segments = inferSegmentsFromDistanceDuration(
      Math.round(Math.max(0, base.km) * 1000),
      Math.round(Math.max(0, base.minutes) * 60),
    );
  }

  if (base.minutes === 0 && segments.distanceM < 80 && !params.isVehicleSwitch) {
    return {
      ...base,
      baseMinutes: 0,
      driveWithTrafficMin: 0,
      trafficDelayMin: 0,
      fixedBufferMin: 0,
      bufferMin: 0,
      realTotalMin: 0,
      appliedWindowLabel: 'Vor Ort (0 Min.)',
      trafficRegime: 'OFF_PEAK',
    };
  }

  const calc = calculateRealisticTravelTime({
    segments,
    profile,
    departureDate: params.departureDate,
    departureTime: params.departureTime,
    contextType: params.contextType ?? 'transfer',
    bookedDurationMin: params.bookedDurationMin,
    isVehicleSwitch: params.isVehicleSwitch,
    isBuddyHandover: params.isBuddyHandover,
    includeHandoverBuffer: params.includeHandoverBuffer,
    holidayPeriods: params.holidayPeriods,
    routingSource: base.method === 'osrm' ? 'osrm_cached' : 'heuristic',
  });

  const drivePlusWindowMin = calc.driveWithTrafficMin + calc.fixedBufferMin;
  return {
    ...base,
    minutes:
      params.includeHandoverBuffer || params.isVehicleSwitch || params.contextType === 'exam'
        ? calc.realTotalMin
        : drivePlusWindowMin,
    baseMinutes: base.minutes,
    driveWithTrafficMin: calc.driveWithTrafficMin,
    trafficDelayMin: calc.trafficDelayMin,
    fixedBufferMin: calc.fixedBufferMin,
    bufferMin: calc.bufferMin,
    realTotalMin: calc.realTotalMin,
    appliedWindowLabel: calc.appliedWindowLabel,
    trafficRegime: calc.trafficRegime,
  };
}

export function branchToLocation(branch: BranchDto): LocationDescriptor {
  return {
    label: branch.name,
    addressText: formatAddress({
      street: branch.street,
      postalCode: branch.postalCode,
      city: branch.city,
    }),
    postalCode: branch.postalCode,
    city: branch.city,
    street: branch.street,
    lat: branch.lat,
    lng: branch.lng,
  };
}

export function studentHomeToLocation(student: StudentDto): LocationDescriptor {
  return {
    label: `Wohnort ${student.fullName}`,
    addressText: formatAddress({
      street: student.homeStreet,
      postalCode: student.homePostalCode,
      city: student.homeCity,
    }),
    postalCode: student.homePostalCode,
    city: student.homeCity,
    street: student.homeStreet,
    lat: student.homeLat,
    lng: student.homeLng,
  };
}

export function hasInstructorHomeAddress(profile?: InstructorProfileDto | null): boolean {
  return Boolean(
    profile &&
      (profile.homeStreet.trim() || profile.homePostalCode.trim() || profile.homeCity.trim()),
  );
}

export function instructorHomeToLocation(profile: InstructorProfileDto): LocationDescriptor {
  return {
    label: 'Wohnort Fahrlehrer',
    addressText: formatAddress({
      street: profile.homeStreet,
      postalCode: profile.homePostalCode,
      city: profile.homeCity,
    }),
    postalCode: profile.homePostalCode,
    city: profile.homeCity,
    street: profile.homeStreet,
    lat: profile.homeLat,
    lng: profile.homeLng,
  };
}

export interface VehicleDayAnchorResult {
  source: 'instructor_home' | 'secondary_branch' | 'vehicle_branch' | 'default_branch';
  branch: BranchDto | null;
  location: LocationDescriptor;
}

/**
 * Resolves where a day starts or ends for a given primary vehicle (and optional
 * secondary/trailer vehicle). Non-private secondary equipment (e.g. a trailer or
 * training motorcycle parked at a depot/branch) overrides a privately kept tractor.
 * Privately used vehicles start/end at the instructor's home when configured,
 * otherwise fall back to the vehicle's assigned branch or default start/end branch.
 */
export function resolveVehicleDayAnchorLocation(params: {
  vehicle: VehicleDto | null | undefined;
  secondaryVehicle?: VehicleDto | null | undefined;
  branches: BranchDto[];
  instructorProfile?: InstructorProfileDto | null;
  role: 'start' | 'end';
}): VehicleDayAnchorResult {
  const activeBranches = params.branches.filter((b) => b.isActive);
  const findBranch = (id: string | null | undefined): BranchDto | null =>
    id
      ? activeBranches.find((b) => b.id === id) ??
        params.branches.find((b) => b.id === id) ??
        null
      : null;

  const fallbackBranch =
    (params.role === 'start'
      ? activeBranches.find((b) => b.isDefaultStart)
      : activeBranches.find((b) => b.isDefaultEnd)) ??
    activeBranches[0] ??
    params.branches[0] ??
    null;

  const vehicleBranch = findBranch(params.vehicle?.homeBranchId);

  if (params.secondaryVehicle && !params.secondaryVehicle.usedPrivately) {
    const secondaryBranch = findBranch(params.secondaryVehicle.homeBranchId);
    const chosenBranch = secondaryBranch ?? vehicleBranch ?? fallbackBranch;
    if (chosenBranch) {
      return {
        source: secondaryBranch
          ? 'secondary_branch'
          : vehicleBranch
            ? 'vehicle_branch'
            : 'default_branch',
        branch: chosenBranch,
        location: branchToLocation(chosenBranch),
      };
    }
  }

  if (params.vehicle?.usedPrivately && hasInstructorHomeAddress(params.instructorProfile)) {
    return {
      source: 'instructor_home',
      branch: null,
      location: instructorHomeToLocation(params.instructorProfile!),
    };
  }

  const chosenBranch = vehicleBranch ?? fallbackBranch;
  if (chosenBranch) {
    return {
      source: vehicleBranch ? 'vehicle_branch' : 'default_branch',
      branch: chosenBranch,
      location: branchToLocation(chosenBranch),
    };
  }

  return {
    source: 'default_branch',
    branch: null,
    location: {
      label: params.role === 'start' ? 'Startpunkt' : 'Endpunkt',
      addressText: '',
      postalCode: '',
      city: '',
      street: '',
      lat: null,
      lng: null,
    },
  };
}

export interface EndOfDayAnchorResolution {
  enabled: boolean;
  anchorType: EndOfDayAnchorType;
  weight: EndOfDayWeight;
  branchId: string | null;
  label: string;
  location: LocationDescriptor | null;
}

export function getEndOfDayWeightMultiplier(
  weight?: EndOfDayWeight | null,
): { minutesFactor: number; kmFactor: number } {
  if (weight === 'low') return { minutesFactor: 0.8, kmFactor: 0.2 };
  if (weight === 'high') return { minutesFactor: 3.5, kmFactor: 1.0 };
  return { minutesFactor: 1.8, kmFactor: 0.5 };
}

/**
 * Resolves the instructor's configured End-of-Day anchor location (#1 End-of-Day Home-Routing).
 */
export function resolveEndOfDayAnchorLocation(params: {
  instructorProfile?: InstructorProfileDto | null;
  vehicle?: VehicleDto | null;
  secondaryVehicle?: VehicleDto | null;
  branches: BranchDto[];
}): EndOfDayAnchorResolution {
  const profile = params.instructorProfile;
  const enabled = profile?.endOfDayAnchorEnabled !== false;
  const anchorType: EndOfDayAnchorType = !enabled
    ? 'none'
    : profile?.endOfDayAnchorType ?? 'instructor_home';
  const weight: EndOfDayWeight = profile?.endOfDayWeight ?? 'medium';

  if (!enabled || anchorType === 'none') {
    return {
      enabled: false,
      anchorType: 'none',
      weight,
      branchId: null,
      label: 'Deaktiviert',
      location: null,
    };
  }

  const activeBranches = params.branches.filter((b) => b.isActive);
  const findBranch = (id: string | null | undefined): BranchDto | null =>
    id
      ? activeBranches.find((b) => b.id === id) ??
        params.branches.find((b) => b.id === id) ??
        null
      : null;

  if (anchorType === 'custom' && profile?.endOfDayAnchorAddress?.trim()) {
    const addr = profile.endOfDayAnchorAddress.trim();
    return {
      enabled: true,
      anchorType: 'custom',
      weight,
      branchId: null,
      label: addr,
      location: {
        label: 'Feierabend-Anker',
        addressText: addr,
        lat: profile.endOfDayAnchorLat ?? null,
        lng: profile.endOfDayAnchorLng ?? null,
      },
    };
  }

  if (anchorType === 'branch') {
    const chosenBranch =
      findBranch(profile?.endOfDayAnchorBranchId) ??
      activeBranches.find((b) => b.isDefaultEnd) ??
      activeBranches.find((b) => b.isDefaultStart) ??
      activeBranches[0] ??
      params.branches[0] ??
      null;
    if (chosenBranch) {
      return {
        enabled: true,
        anchorType: 'branch',
        weight,
        branchId: chosenBranch.id,
        label: chosenBranch.name,
        location: branchToLocation(chosenBranch),
      };
    }
  }

  if (anchorType === 'instructor_home' && hasInstructorHomeAddress(profile)) {
    return {
      enabled: true,
      anchorType: 'instructor_home',
      weight,
      branchId: null,
      label: 'Wohnort Fahrlehrer',
      location: instructorHomeToLocation(profile!),
    };
  }

  const vehAnchor = resolveVehicleDayAnchorLocation({
    vehicle: params.vehicle ?? null,
    secondaryVehicle: params.secondaryVehicle ?? null,
    branches: params.branches,
    instructorProfile: profile,
    role: 'end',
  });

  if (!vehAnchor.location.addressText && vehAnchor.location.lat == null) {
    return {
      enabled: false,
      anchorType,
      weight,
      branchId: null,
      label: 'Nicht konfiguriert',
      location: null,
    };
  }

  return {
    enabled: true,
    anchorType,
    weight,
    branchId: vehAnchor.branch?.id ?? null,
    label: vehAnchor.location.label,
    location: vehAnchor.location,
  };
}
