import type {
  BranchDto,
  ExternalVehicleBusySlot,
  InstructorProfileDto,
  LicenseClass,
  PlannedRideDto,
  SchoolHolidayPeriodDto,
  SpecialLocationDto,
  StudentDto,
  StudentLocationCategory,
  TrafficProfileDto,
  TransmissionType,
  VehicleDto,
  VehicleType,
  WorkRulesDto,
} from '../types.js';
import {
  branchToLocation,
  estimateLocationTravel,
  estimateLocationTravelWithTraffic,
  formatAddress,
  hasInstructorHomeAddress,
  instructorHomeToLocation,
  type LocationDescriptor,
  type RoadMatrix,
  studentHomeToLocation,
} from './distance.js';
import {
  SPECIAL_LOCATION_CATEGORY_ANON_LABELS,
  STUDENT_LOCATION_CATEGORY_ANON_LABELS,
} from './studentLocations.js';
import { isRideActiveStatus } from './trainingRules.js';
import { matchVehicleByCode } from './vehicles.js';

export interface AnonymizedBranchEntry {
  anonId: string;
  realId: string;
  realName: string;
}

export interface AnonymizedVehicleEntry {
  anonId: string;
  realId: string;
  realCode: string;
  vehicleType: VehicleType;
  transmission: TransmissionType;
  compatibleClasses: LicenseClass[];
  usedPrivately: boolean;
  homeBranchAnonId?: string;
  homeCustomAnonId?: string;
}

export interface AnonymizedStudentEntry {
  anonId: string;
  realId: string;
  realName: string;
  licenseClass: LicenseClass;
  branchAnonId: string;
  clusterBranchAnonId: string;
}

export interface AnonymizedCustomLocation {
  anonId: string;
  key: string;
  realLabel: string;
  realAddress: string;
  postalCode?: string;
  lat?: number | null;
  lng?: number | null;
  realSpecialLocationId?: string;
  categoryLabelDe?: string;
}

export interface AnonymizedStudentLocationEntry {
  anonId: string;
  studentAnonId: string;
  realStudentId: string;
  realLocationId: string;
  category: StudentLocationCategory;
  categoryLabelDe: string;
  realLabel: string;
  realAddress: string;
  postalCode?: string;
  lat: number | null;
  lng: number | null;
}

export interface AnonymizedLockedRideEntry {
  anonId: string;
  realId: string;
  studentAnonId: string;
  studentRealName: string;
  date: string;
  startTime: string;
  endTime: string;
}

export interface AnonymizationSession {
  students: AnonymizedStudentEntry[];
  branches: AnonymizedBranchEntry[];
  vehicles: AnonymizedVehicleEntry[];
  customLocations: AnonymizedCustomLocation[];
  studentLocations: AnonymizedStudentLocationEntry[];
  lockedRides: AnonymizedLockedRideEntry[];
  studentByRealId: Record<string, AnonymizedStudentEntry>;
  studentByAnonId: Record<string, AnonymizedStudentEntry>;
  branchByRealId: Record<string, AnonymizedBranchEntry>;
  branchByAnonId: Record<string, AnonymizedBranchEntry>;
  vehicleByRealId: Record<string, AnonymizedVehicleEntry>;
  vehicleByAnonId: Record<string, AnonymizedVehicleEntry>;
  customByKey: Record<string, AnonymizedCustomLocation>;
  customByAnonId: Record<string, AnonymizedCustomLocation>;
  specialLocationByRealId: Record<string, AnonymizedCustomLocation>;
  studentLocationByRealId: Record<string, AnonymizedStudentLocationEntry>;
  studentLocationByAnonId: Record<string, AnonymizedStudentLocationEntry>;
  lockedRideByRealId: Record<string, AnonymizedLockedRideEntry>;
  lockedRideByAnonId: Record<string, AnonymizedLockedRideEntry>;
  startAnonLabel: string;
  startLocationId: string;
  hasInstructorHome: boolean;
  instructorHomeAnonId: 'H1' | null;
  endOfDayAnchorAnonId?: 'EOD1' | null;
}

export interface CreateAnonymizationSessionInput {
  instructorProfile?: InstructorProfileDto | null;
  branches: BranchDto[];
  specialLocations?: SpecialLocationDto[];
  vehicles: VehicleDto[];
  students: StudentDto[];
  selectedStudentIds?: string[];
  lockedLessons: PlannedRideDto[];
  externalVehicleBusySlots?: ExternalVehicleBusySlot[];
  workRules: WorkRulesDto;
  rangeStart: string;
  rangeEnd: string;
  roadMatrix?: RoadMatrix;
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function makeCustomLocationKey(label: string, address: string): string {
  return `${label.trim().toLowerCase()}|${address.trim().toLowerCase()}`;
}

export function createAnonymizationSession(
  input: CreateAnonymizationSessionInput,
): AnonymizationSession {
  const activeAnchors = input.lockedLessons.filter(
    (l) => isRideActiveStatus(l.status) && l.date >= input.rangeStart && l.date <= input.rangeEnd,
  );

  const eligibleStudents = input.students.filter(
    (s) =>
      s.isActive &&
      s.studentStatus === 'active' &&
      (!input.selectedStudentIds || input.selectedStudentIds.includes(s.id)),
  );

  const includedStudents: StudentDto[] = [...eligibleStudents];
  for (const anchor of activeAnchors) {
    if (!includedStudents.some((s) => s.id === anchor.studentId)) {
      const found = input.students.find((s) => s.id === anchor.studentId);
      if (found) includedStudents.push(found);
    }
  }

  const neededBranchIds = new Set<string>();
  for (const b of input.branches) {
    if (b.isActive) neededBranchIds.add(b.id);
  }
  for (const s of includedStudents) {
    if (s.defaultBranchId) neededBranchIds.add(s.defaultBranchId);
  }
  for (const l of activeAnchors) {
    if (l.branchId) neededBranchIds.add(l.branchId);
  }

  const activeVehicles = input.vehicles.filter((v) => v.isActive);
  const includedVehicles = activeVehicles.length > 0 ? activeVehicles : input.vehicles;
  for (const v of includedVehicles) {
    if (v.homeBranchId) neededBranchIds.add(v.homeBranchId);
  }
  for (const slot of input.externalVehicleBusySlots ?? []) {
    if (slot.pickupBranchId) neededBranchIds.add(slot.pickupBranchId);
    if (slot.dropoffBranchId) neededBranchIds.add(slot.dropoffBranchId);
  }

  const includedBranches = input.branches.filter((b) => neededBranchIds.has(b.id));
  const branches: AnonymizedBranchEntry[] = [];
  const branchByRealId: Record<string, AnonymizedBranchEntry> = {};
  const branchByAnonId: Record<string, AnonymizedBranchEntry> = {};

  includedBranches.forEach((b, idx) => {
    const entry: AnonymizedBranchEntry = {
      anonId: `F${idx + 1}`,
      realId: b.id,
      realName: b.name,
    };
    branches.push(entry);
    branchByRealId[b.id] = entry;
    branchByAnonId[entry.anonId] = entry;
  });

  const vehicles: AnonymizedVehicleEntry[] = [];
  const vehicleByRealId: Record<string, AnonymizedVehicleEntry> = {};
  const vehicleByAnonId: Record<string, AnonymizedVehicleEntry> = {};

  includedVehicles.forEach((v, idx) => {
    const entry: AnonymizedVehicleEntry = {
      anonId: `V${idx + 1}`,
      realId: v.id,
      realCode: v.code,
      vehicleType: v.vehicleType,
      transmission: v.transmission,
      compatibleClasses: [...v.compatibleClasses],
      usedPrivately: Boolean(v.usedPrivately),
      homeBranchAnonId: v.homeBranchId ? branchByRealId[v.homeBranchId]?.anonId : undefined,
    };
    vehicles.push(entry);
    vehicleByRealId[v.id] = entry;
    vehicleByAnonId[entry.anonId] = entry;
  });

  const clusterPool =
    includedBranches.filter((b) => b.isActive).length > 0
      ? includedBranches.filter((b) => b.isActive)
      : includedBranches;

  const students: AnonymizedStudentEntry[] = [];
  const studentByRealId: Record<string, AnonymizedStudentEntry> = {};
  const studentByAnonId: Record<string, AnonymizedStudentEntry> = {};

  includedStudents.forEach((s, idx) => {
    const anonId = `S${idx + 1}`;
    const branchAnonId =
      (s.defaultBranchId && branchByRealId[s.defaultBranchId]?.anonId) ||
      branches[0]?.anonId ||
      'F1';

    let clusterBranchAnonId = branchAnonId;
    if (clusterPool.length > 0) {
      const sLoc = studentHomeToLocation(s);
      let bestBranch = clusterPool[0];
      let bestMin = Number.POSITIVE_INFINITY;
      for (const b of clusterPool) {
        const est = estimateLocationTravel(sLoc, branchToLocation(b), input.roadMatrix);
        if (est.minutes < bestMin) {
          bestMin = est.minutes;
          bestBranch = b;
        }
      }
      clusterBranchAnonId = branchByRealId[bestBranch.id]?.anonId ?? branchAnonId;
    }

    const entry: AnonymizedStudentEntry = {
      anonId,
      realId: s.id,
      realName: s.fullName,
      licenseClass: s.licenseClass,
      branchAnonId,
      clusterBranchAnonId,
    };
    students.push(entry);
    studentByRealId[s.id] = entry;
    studentByAnonId[anonId] = entry;
  });

  const customLocations: AnonymizedCustomLocation[] = [];
  const customByKey: Record<string, AnonymizedCustomLocation> = {};
  const customByAnonId: Record<string, AnonymizedCustomLocation> = {};
  const specialLocationByRealId: Record<string, AnonymizedCustomLocation> = {};
  const studentLocations: AnonymizedStudentLocationEntry[] = [];
  const studentLocationByRealId: Record<string, AnonymizedStudentLocationEntry> = {};
  const studentLocationByAnonId: Record<string, AnonymizedStudentLocationEntry> = {};

  const registerCustom = (
    label: string,
    address: string,
    lat?: number | null,
    lng?: number | null,
    extra?: { realSpecialLocationId?: string; categoryLabelDe?: string },
  ) => {
    const key = makeCustomLocationKey(label, address);
    if (!key || key === '|') return;
    if (customByKey[key]) {
      if (
        (customByKey[key].lat == null || customByKey[key].lng == null) &&
        typeof lat === 'number' &&
        typeof lng === 'number'
      ) {
        customByKey[key].lat = lat;
        customByKey[key].lng = lng;
      }
      if (extra?.realSpecialLocationId && !customByKey[key].realSpecialLocationId) {
        customByKey[key].realSpecialLocationId = extra.realSpecialLocationId;
        specialLocationByRealId[extra.realSpecialLocationId] = customByKey[key];
      }
      return;
    }
    const anonId = `X${customLocations.length + 1}`;
    const postalMatch = address.match(/\b(\d{5})\b/);
    const entry: AnonymizedCustomLocation = {
      anonId,
      key,
      realLabel: label.trim() || `Sonderort ${anonId}`,
      realAddress: address.trim(),
      postalCode: postalMatch?.[1],
      lat: typeof lat === 'number' ? lat : null,
      lng: typeof lng === 'number' ? lng : null,
      ...(extra?.realSpecialLocationId ? { realSpecialLocationId: extra.realSpecialLocationId } : {}),
      ...(extra?.categoryLabelDe ? { categoryLabelDe: extra.categoryLabelDe } : {}),
    };
    customLocations.push(entry);
    customByKey[key] = entry;
    customByAnonId[anonId] = entry;
    if (extra?.realSpecialLocationId) {
      specialLocationByRealId[extra.realSpecialLocationId] = entry;
    }
  };

  // Register active or referenced school-wide special locations as X#
  const referencedSpecialIds = new Set<string>();
  for (const s of includedStudents) {
    for (const av of s.availabilities) {
      if (av.pickupLocationType === 'special_location' && av.pickupLocationId) {
        referencedSpecialIds.add(av.pickupLocationId);
      }
      if (av.dropoffLocationType === 'special_location' && av.dropoffLocationId) {
        referencedSpecialIds.add(av.dropoffLocationId);
      }
    }
  }
  for (const sp of input.specialLocations ?? []) {
    if (!sp.isActive && !referencedSpecialIds.has(sp.id)) continue;
    const addr = formatAddress({ street: sp.street, postalCode: sp.postalCode, city: sp.city });
    registerCustom(sp.label, addr, sp.latitude, sp.longitude, {
      realSpecialLocationId: sp.id,
      categoryLabelDe: SPECIAL_LOCATION_CATEGORY_ANON_LABELS[sp.locationCategory] ?? 'Sonderort',
    });
  }

  for (const anchor of activeAnchors) {
    if (
      anchor.pickupType === 'custom' ||
      anchor.pickupType === 'handoff' ||
      anchor.pickupType === 'meeting_point'
    ) {
      registerCustom(anchor.pickupLabel, anchor.pickupAddress, anchor.pickupLat, anchor.pickupLng);
    }
    if (
      anchor.dropoffType === 'custom' ||
      anchor.dropoffType === 'handoff' ||
      anchor.dropoffType === 'meeting_point'
    ) {
      registerCustom(
        anchor.dropoffLabel,
        anchor.dropoffAddress,
        anchor.dropoffLat,
        anchor.dropoffLng,
      );
    }
  }

  for (const s of includedStudents) {
    const sAnonId = studentByRealId[s.id]?.anonId ?? 'S?';
    let locIdx = 0;
    for (const loc of s.savedLocations ?? []) {
      if (loc.isDefaultHome) continue;
      locIdx += 1;
      const locAnonId = `${sAnonId}_LOC_${locIdx}`;
      const addr = formatAddress({
        street: loc.street,
        postalCode: loc.postalCode,
        city: loc.city,
      });
      const entry: AnonymizedStudentLocationEntry = {
        anonId: locAnonId,
        studentAnonId: sAnonId,
        realStudentId: s.id,
        realLocationId: loc.id,
        category: loc.locationCategory,
        categoryLabelDe: STUDENT_LOCATION_CATEGORY_ANON_LABELS[loc.locationCategory] ?? 'Sonderort',
        realLabel: loc.label.trim() || STUDENT_LOCATION_CATEGORY_ANON_LABELS[loc.locationCategory],
        realAddress: addr,
        postalCode: loc.postalCode || undefined,
        lat: loc.latitude ?? null,
        lng: loc.longitude ?? null,
      };
      studentLocations.push(entry);
      studentLocationByRealId[loc.id] = entry;
      studentLocationByAnonId[locAnonId] = entry;
    }

    for (const avail of s.availabilities) {
      const overrideAddr = avail.pickupOverrideAddress?.trim();
      const pickupAdhoc = avail.pickupAdhocAddress?.trim() || overrideAddr;
      if (pickupAdhoc) {
        registerCustom(
          pickupAdhoc,
          pickupAdhoc,
          avail.pickupAdhocLat ?? avail.pickupOverrideLat ?? null,
          avail.pickupAdhocLng ?? avail.pickupOverrideLng ?? null,
        );
      }
      const dropoffAdhoc = avail.dropoffAdhocAddress?.trim();
      if (dropoffAdhoc) {
        registerCustom(
          dropoffAdhoc,
          dropoffAdhoc,
          avail.dropoffAdhocLat ?? null,
          avail.dropoffAdhocLng ?? null,
        );
      }
    }
  }

  for (const vEntry of vehicles) {
    if (vEntry.homeBranchAnonId) continue;
    const realV = includedVehicles.find((item) => item.id === vEntry.realId);
    const homeLoc = realV?.homeLocation?.trim();
    if (!homeLoc) continue;
    const matchingBranch = includedBranches.find(
      (b) => b.name.trim().toLowerCase() === homeLoc.toLowerCase(),
    );
    if (matchingBranch) {
      vEntry.homeBranchAnonId = branchByRealId[matchingBranch.id]?.anonId;
      continue;
    }
    registerCustom(homeLoc, homeLoc);
    const key = makeCustomLocationKey(homeLoc, homeLoc);
    vEntry.homeCustomAnonId = customByKey[key]?.anonId;
  }

  // Register non-branch handover points from colleagues' shared vehicle slots without any PII labels
  for (const slot of input.externalVehicleBusySlots ?? []) {
    if (!slot.pickupBranchId && slot.pickupLat != null && slot.pickupLng != null) {
      registerCustom(
        'Übergabeort',
        `HANDOVER_${slot.rideId.slice(0, 8)}_START`,
        slot.pickupLat,
        slot.pickupLng,
      );
    }
    if (!slot.dropoffBranchId && slot.dropoffLat != null && slot.dropoffLng != null) {
      registerCustom(
        'Übergabeort',
        `HANDOVER_${slot.rideId.slice(0, 8)}_END`,
        slot.dropoffLat,
        slot.dropoffLng,
      );
    }
  }

  const lockedRides: AnonymizedLockedRideEntry[] = [];
  const lockedRideByRealId: Record<string, AnonymizedLockedRideEntry> = {};
  const lockedRideByAnonId: Record<string, AnonymizedLockedRideEntry> = {};

  const sortedAnchors = [...activeAnchors].sort((a, b) =>
    `${a.date}_${a.startTime}`.localeCompare(`${b.date}_${b.startTime}`),
  );
  sortedAnchors.forEach((anchor, idx) => {
    const anonId = `LOCKED_${idx + 1}`;
    const sEntry = studentByRealId[anchor.studentId];
    const entry: AnonymizedLockedRideEntry = {
      anonId,
      realId: anchor.id,
      studentAnonId: sEntry?.anonId ?? 'S?',
      studentRealName: sEntry?.realName ?? 'Fahrschüler',
      date: anchor.date,
      startTime: anchor.startTime,
      endTime: anchor.endTime,
    };
    lockedRides.push(entry);
    lockedRideByRealId[anchor.id] = entry;
    lockedRideByAnonId[anonId] = entry;
  });

  const defaultBranch =
    includedBranches.find((b) => b.isDefaultStart) ?? includedBranches[0];
  const startAnonBranch = defaultBranch ? branchByRealId[defaultBranch.id] : undefined;
  const hasInstructorHome = hasInstructorHomeAddress(input.instructorProfile);
  const hasCustomEodAnchor = Boolean(
    input.instructorProfile?.endOfDayAnchorEnabled !== false &&
      input.instructorProfile?.endOfDayAnchorType === 'custom' &&
      input.instructorProfile?.endOfDayAnchorAddress?.trim(),
  );

  return {
    students,
    branches,
    vehicles,
    customLocations,
    studentLocations,
    lockedRides,
    studentByRealId,
    studentByAnonId,
    branchByRealId,
    branchByAnonId,
    vehicleByRealId,
    vehicleByAnonId,
    customByKey,
    customByAnonId,
    specialLocationByRealId,
    studentLocationByRealId,
    studentLocationByAnonId,
    lockedRideByRealId,
    lockedRideByAnonId,
    startAnonLabel: startAnonBranch ? `Filiale ${startAnonBranch.anonId}` : 'START',
    startLocationId: startAnonBranch ? startAnonBranch.anonId : 'START',
    hasInstructorHome,
    instructorHomeAnonId: hasInstructorHome ? 'H1' : null,
    endOfDayAnchorAnonId: hasCustomEodAnchor ? 'EOD1' : null,
  };
}

function customToLocation(custom: AnonymizedCustomLocation): LocationDescriptor {
  return {
    label: custom.anonId,
    addressText: custom.realAddress,
    postalCode: custom.postalCode,
    lat: custom.lat ?? null,
    lng: custom.lng ?? null,
  };
}

function studentLocationToDescriptor(loc: AnonymizedStudentLocationEntry): LocationDescriptor {
  return {
    label: loc.anonId,
    addressText: loc.realAddress,
    postalCode: loc.postalCode,
    lat: loc.lat,
    lng: loc.lng,
  };
}

function collectAnonymizedMatrixNodes(
  session: AnonymizationSession,
  branches: BranchDto[],
  students: StudentDto[],
  instructorProfile?: InstructorProfileDto | null,
): Array<{ id: string; loc: LocationDescriptor; isCoreAnchor: boolean; ownerStudent?: string }> {
  const nodes: Array<{ id: string; loc: LocationDescriptor; isCoreAnchor: boolean; ownerStudent?: string }> = [];

  if (session.hasInstructorHome && instructorProfile && hasInstructorHomeAddress(instructorProfile)) {
    nodes.push({
      id: session.instructorHomeAnonId ?? 'H1',
      loc: instructorHomeToLocation(instructorProfile),
      isCoreAnchor: true,
    });
  }

  if (
    session.endOfDayAnchorAnonId &&
    instructorProfile?.endOfDayAnchorAddress?.trim()
  ) {
    nodes.push({
      id: session.endOfDayAnchorAnonId,
      loc: {
        label: 'Feierabend-Anker',
        addressText: instructorProfile.endOfDayAnchorAddress.trim(),
        lat: instructorProfile.endOfDayAnchorLat ?? null,
        lng: instructorProfile.endOfDayAnchorLng ?? null,
      },
      isCoreAnchor: true,
    });
  }

  for (const bEntry of session.branches) {
    const real = branches.find((b) => b.id === bEntry.realId);
    if (real) {
      nodes.push({
        id: bEntry.anonId,
        loc: branchToLocation(real),
        isCoreAnchor: true,
      });
    }
  }

  for (const sEntry of session.students) {
    const real = students.find((s) => s.id === sEntry.realId);
    if (real) {
      nodes.push({
        id: `${sEntry.anonId}_HOME`,
        loc: studentHomeToLocation(real),
        isCoreAnchor: false,
        ownerStudent: sEntry.anonId,
      });
    }
  }

  for (const sl of session.studentLocations) {
    nodes.push({
      id: sl.anonId,
      loc: studentLocationToDescriptor(sl),
      isCoreAnchor: false,
      ownerStudent: sl.studentAnonId,
    });
  }

  for (const custom of session.customLocations) {
    nodes.push({
      id: custom.anonId,
      loc: customToLocation(custom),
      isCoreAnchor: true,
    });
  }

  return nodes;
}

function formatSparseTravelMatrix(
  nodes: Array<{ id: string; loc: LocationDescriptor; isCoreAnchor: boolean; ownerStudent?: string }>,
  getMinutes: (from: LocationDescriptor, to: LocationDescriptor) => number,
): Record<string, Record<string, number>> {
  const matrix: Record<string, Record<string, number>> = {};
  const fullMode = nodes.length <= 20;

  for (const from of nodes) {
    const distList = nodes
      .filter((to) => to.id !== from.id)
      .map((to) => ({
        to,
        minutes: getMinutes(from.loc, to.loc),
      }));

    if (fullMode) {
      const row: Record<string, number> = { [from.id]: 0 };
      for (const item of distList) {
        row[item.to.id] = item.minutes;
      }
      matrix[from.id] = row;
    } else {
      const row: Record<string, number> = { [from.id]: 0 };
      const sortedPeers = distList.slice().sort((a, b) => a.minutes - b.minutes);
      let extraCount = 0;
      for (const item of sortedPeers) {
        const sameOwner =
          Boolean(from.ownerStudent) && item.to.ownerStudent === from.ownerStudent;
        if (item.to.isCoreAnchor || sameOwner || item.minutes <= 12 || extraCount < 8) {
          row[item.to.id] = item.minutes;
          if (!item.to.isCoreAnchor && !sameOwner) {
            extraCount += 1;
          }
        }
      }
      matrix[from.id] = row;
    }
  }

  return matrix;
}

/**
 * Computes an anonymized pairwise travel_time_matrix (in driving minutes) across
 * H1, active branches F#, student homes S#_HOME, student saved locations S#_LOC_#,
 * and special/adhoc locations X#. Contains zero plain addresses.
 */
export function buildAnonymizedTravelTimeMatrix(
  session: AnonymizationSession,
  branches: BranchDto[],
  students: StudentDto[],
  roadMatrix?: RoadMatrix,
  instructorProfile?: InstructorProfileDto | null,
): Record<string, Record<string, number>> {
  const nodes = collectAnonymizedMatrixNodes(session, branches, students, instructorProfile);
  return formatSparseTravelMatrix(
    nodes,
    (from, to) => estimateLocationTravel(from, to, roadMatrix).minutes,
  );
}

/**
 * Computes pseudonymized period-specific travel-time matrices (morning school peak,
 * off-peak, afternoon commute peak) when an active non-neutral traffic profile is enabled.
 */
export function buildAnonymizedPeriodTravelMatrices(params: {
  session: AnonymizationSession;
  branches: BranchDto[];
  students: StudentDto[];
  roadMatrix?: RoadMatrix;
  instructorProfile?: InstructorProfileDto | null;
  trafficProfile?: TrafficProfileDto | null;
  holidayPeriods?: SchoolHolidayPeriodDto[];
  sampleDate: string;
}): {
  morning_peak: Record<string, Record<string, number>>;
  off_peak: Record<string, Record<string, number>>;
  afternoon_peak: Record<string, Record<string, number>>;
} | null {
  const profile = params.trafficProfile;
  if (!profile || !profile.isActive || profile.presetKey === 'neutral') {
    return null;
  }

  const nodes = collectAnonymizedMatrixNodes(
    params.session,
    params.branches,
    params.students,
    params.instructorProfile,
  );

  const computeForTime = (departureTime: string) =>
    formatSparseTravelMatrix(nodes, (from, to) =>
      estimateLocationTravelWithTraffic({
        from,
        to,
        roadMatrix: params.roadMatrix,
        trafficProfile: profile,
        holidayPeriods: params.holidayPeriods,
        departureDate: params.sampleDate,
        departureTime,
        contextType: 'transfer',
      }).minutes,
    );

  return {
    morning_peak: computeForTime('07:30'),
    off_peak: computeForTime('10:00'),
    afternoon_peak: computeForTime('16:30'),
  };
}

export function buildAnonymizedDistanceMatrix(
  session: AnonymizationSession,
  branches: BranchDto[],
  students: StudentDto[],
  roadMatrix?: RoadMatrix,
  instructorProfile?: InstructorProfileDto | null,
): string {
  if (session.students.length === 0) {
    return 'Keine aktiven Fahrschüler ausgewählt.';
  }

  const branchLocByAnon = new Map<string, LocationDescriptor>();
  for (const bEntry of session.branches) {
    const realBranch = branches.find((b) => b.id === bEntry.realId);
    if (realBranch) {
      branchLocByAnon.set(bEntry.anonId, branchToLocation(realBranch));
    }
  }

  const studentLocByAnon = new Map<string, LocationDescriptor>();
  for (const sEntry of session.students) {
    const realStudent = students.find((s) => s.id === sEntry.realId);
    if (realStudent) {
      studentLocByAnon.set(sEntry.anonId, studentHomeToLocation(realStudent));
    }
  }

  const lines: string[] = [];

  if (session.hasInstructorHome && instructorProfile && hasInstructorHomeAddress(instructorProfile)) {
    const hLoc = instructorHomeToLocation(instructorProfile);
    const branchDists = session.branches
      .map((bEntry) => {
        const bLoc = branchLocByAnon.get(bEntry.anonId);
        if (!bLoc) return null;
        return {
          anonId: bEntry.anonId,
          est: estimateLocationTravel(hLoc, bLoc, roadMatrix),
        };
      })
      .filter((x): x is { anonId: string; est: ReturnType<typeof estimateLocationTravel> } =>
        Boolean(x),
      )
      .sort((a, b) => a.est.minutes - b.est.minutes)
      .map((item) => `${item.anonId}: ~${item.est.minutes}m/${item.est.km}km`)
      .join(', ');

    const studentDists = session.students
      .map((sEntry) => {
        const sLoc = studentLocByAnon.get(sEntry.anonId);
        if (!sLoc) return null;
        return {
          anonId: sEntry.anonId,
          est: estimateLocationTravel(hLoc, sLoc, roadMatrix),
        };
      })
      .filter((x): x is { anonId: string; est: ReturnType<typeof estimateLocationTravel> } =>
        Boolean(x),
      )
      .sort((a, b) => a.est.minutes - b.est.minutes)
      .map((item) => `${item.anonId}: ~${item.est.minutes}m/${item.est.km}km`)
      .join(', ');

    const customDists = session.customLocations
      .map((c) => {
        const est = estimateLocationTravel(hLoc, customToLocation(c), roadMatrix);
        return `${c.anonId}: ~${est.minutes}m/${est.km}km`;
      })
      .join(', ');

    lines.push(
      `- Wohnort Fahrlehrer (${session.instructorHomeAnonId ?? 'H1'}): Filialen [${
        branchDists || 'k.A.'
      }]; Schüler [${studentDists || 'keine'}]${
        customDists ? `; Sonderorte [${customDists}]` : ''
      }`,
    );
  }

  if (session.endOfDayAnchorAnonId && instructorProfile?.endOfDayAnchorAddress?.trim()) {
    const eodLoc: LocationDescriptor = {
      label: 'Feierabend-Anker',
      addressText: instructorProfile.endOfDayAnchorAddress.trim(),
      lat: instructorProfile.endOfDayAnchorLat ?? null,
      lng: instructorProfile.endOfDayAnchorLng ?? null,
    };
    const eodDists = session.students
      .map((sEntry) => {
        const sLoc = studentLocByAnon.get(sEntry.anonId);
        if (!sLoc) return null;
        const est = estimateLocationTravel(eodLoc, sLoc, roadMatrix);
        return `${sEntry.anonId}: ~${est.minutes}m/${est.km}km`;
      })
      .filter((x): x is string => Boolean(x))
      .join(', ');
    lines.push(
      `- Tagesend-Zielort-Anker (${session.endOfDayAnchorAnonId}): Schüler [${eodDists || 'keine'}]`,
    );
  }

  if (session.branches.length > 1) {
    for (const fromB of session.branches) {
      const fromLoc = branchLocByAnon.get(fromB.anonId);
      if (!fromLoc) continue;
      const others = session.branches
        .filter((b) => b.anonId !== fromB.anonId)
        .map((toB) => {
          const toLoc = branchLocByAnon.get(toB.anonId);
          if (!toLoc) return null;
          const est = estimateLocationTravel(fromLoc, toLoc, roadMatrix);
          return `${toB.anonId}: ~${est.minutes}m/${est.km}km`;
        })
        .filter(Boolean)
        .join(', ');
      if (others) {
        lines.push(`- Filiale ${fromB.anonId} -> andere Filialen: ${others}`);
      }
    }
  }

  for (const sEntry of session.students) {
    const sLoc = studentLocByAnon.get(sEntry.anonId);
    if (!sLoc) continue;

    const branchDists = session.branches
      .map((bEntry) => {
        const bLoc = branchLocByAnon.get(bEntry.anonId);
        if (!bLoc) return null;
        return {
          anonId: bEntry.anonId,
          est: estimateLocationTravel(sLoc, bLoc, roadMatrix),
        };
      })
      .filter((x): x is { anonId: string; est: ReturnType<typeof estimateLocationTravel> } =>
        Boolean(x),
      )
      .sort((a, b) => a.est.minutes - b.est.minutes)
      .map((item) => `${item.anonId}: ~${item.est.minutes}m/${item.est.km}km`)
      .join(', ');

    const peerDists = session.students
      .filter((other) => other.anonId !== sEntry.anonId)
      .map((other) => {
        const oLoc = studentLocByAnon.get(other.anonId);
        if (!oLoc) return null;
        return {
          anonId: other.anonId,
          est: estimateLocationTravel(sLoc, oLoc, roadMatrix),
        };
      })
      .filter((x): x is { anonId: string; est: ReturnType<typeof estimateLocationTravel> } =>
        Boolean(x),
      )
      .sort((a, b) => a.est.minutes - b.est.minutes)
      .slice(0, 5)
      .map((item) => `${item.anonId}: ~${item.est.minutes}m/${item.est.km}km`)
      .join(', ');

    const customDists = session.customLocations
      .map((c) => {
        const est = estimateLocationTravel(sLoc, customToLocation(c), roadMatrix);
        return `${c.anonId}: ~${est.minutes}m/${est.km}km`;
      })
      .join(', ');

    lines.push(
      `- Wohnort ${sEntry.anonId} (${sEntry.anonId}_HOME, Cluster ${sEntry.clusterBranchAnonId}): Filialen [${
        branchDists || 'k.A.'
      }]; nächste Schüler [${peerDists || 'keine'}]${
        customDists ? `; Sonderorte [${customDists}]` : ''
      }`,
    );
  }

  for (const sl of session.studentLocations) {
    const slLoc = studentLocationToDescriptor(sl);
    const branchDists = session.branches
      .map((bEntry) => {
        const bLoc = branchLocByAnon.get(bEntry.anonId);
        if (!bLoc) return null;
        const est = estimateLocationTravel(slLoc, bLoc, roadMatrix);
        return `${bEntry.anonId}: ~${est.minutes}m/${est.km}km`;
      })
      .filter(Boolean)
      .join(', ');
    const peerDists = session.students
      .map((other) => {
        const oLoc = studentLocByAnon.get(other.anonId);
        if (!oLoc) return null;
        return {
          anonId: `${other.anonId}_HOME`,
          est: estimateLocationTravel(slLoc, oLoc, roadMatrix),
        };
      })
      .filter((x): x is { anonId: string; est: ReturnType<typeof estimateLocationTravel> } =>
        Boolean(x),
      )
      .sort((a, b) => a.est.minutes - b.est.minutes)
      .slice(0, 4)
      .map((item) => `${item.anonId}: ~${item.est.minutes}m/${item.est.km}km`)
      .join(', ');
    lines.push(
      `- Schüler-Ort ${sl.anonId} (${sl.categoryLabelDe}): Filialen [${
        branchDists || 'k.A.'
      }]; nächste Wohnorte [${peerDists || 'keine'}]`,
    );
  }

  for (const custom of session.customLocations) {
    const cLoc = customToLocation(custom);
    const branchDists = session.branches
      .map((bEntry) => {
        const bLoc = branchLocByAnon.get(bEntry.anonId);
        if (!bLoc) return null;
        return {
          anonId: bEntry.anonId,
          est: estimateLocationTravel(cLoc, bLoc, roadMatrix),
        };
      })
      .filter((x): x is { anonId: string; est: ReturnType<typeof estimateLocationTravel> } =>
        Boolean(x),
      )
      .sort((a, b) => a.est.minutes - b.est.minutes)
      .map((item) => `${item.anonId}: ~${item.est.minutes}m/${item.est.km}km`)
      .join(', ');

    const studentDists = session.students
      .map((other) => {
        const oLoc = studentLocByAnon.get(other.anonId);
        if (!oLoc) return null;
        return {
          anonId: other.anonId,
          est: estimateLocationTravel(cLoc, oLoc, roadMatrix),
        };
      })
      .filter((x): x is { anonId: string; est: ReturnType<typeof estimateLocationTravel> } =>
        Boolean(x),
      )
      .sort((a, b) => a.est.minutes - b.est.minutes)
      .slice(0, 5)
      .map((item) => `${item.anonId}: ~${item.est.minutes}m/${item.est.km}km`)
      .join(', ');

    lines.push(
      `- Sonderort ${custom.anonId}: Filialen [${branchDists || 'k.A.'}]; nächste Schüler [${
        studentDists || 'keine'
      }]`,
    );
  }

  return lines.join('\n');
}

export function sanitizeFreeTextForAi(
  text: string,
  session: AnonymizationSession,
  students: StudentDto[],
  branches: BranchDto[],
  vehicles: VehicleDto[] = [],
  instructorProfile?: InstructorProfileDto | null,
  specialLocations: SpecialLocationDto[] = [],
): string {
  if (!text.trim()) return text;

  const replacements: Array<{ needle: string; replacement: string; wordBound: boolean }> = [];

  if (instructorProfile) {
    if (instructorProfile.homeStreet.trim().length >= 3) {
      replacements.push({
        needle: instructorProfile.homeStreet.trim(),
        replacement: session.instructorHomeAnonId ?? '[Adresse]',
        wordBound: false,
      });
    }
    if (instructorProfile.homePostalCode.trim().length >= 4) {
      replacements.push({
        needle: instructorProfile.homePostalCode.trim(),
        replacement: '[PLZ]',
        wordBound: true,
      });
    }
    if (instructorProfile.homeCity.trim().length >= 3) {
      replacements.push({
        needle: instructorProfile.homeCity.trim(),
        replacement: '[Ort]',
        wordBound: true,
      });
    }
    if (instructorProfile.endOfDayAnchorAddress?.trim() && instructorProfile.endOfDayAnchorAddress.trim().length >= 4) {
      replacements.push({
        needle: instructorProfile.endOfDayAnchorAddress.trim(),
        replacement: session.endOfDayAnchorAnonId ?? 'EOD1',
        wordBound: false,
      });
    }
  }

  const tokenOwners = new Map<string, Set<string>>();
  for (const s of students) {
    for (const part of s.fullName.split(/\s+/)) {
      const cleaned = part.trim();
      if (cleaned.length >= 3) {
        const key = cleaned.toLowerCase();
        const set = tokenOwners.get(key) ?? new Set<string>();
        set.add(s.id);
        tokenOwners.set(key, set);
      }
    }
  }

  for (const s of students) {
    const mappedAnon = session.studentByRealId[s.id]?.anonId ?? 'Schüler';
    if (s.fullName.trim()) {
      replacements.push({
        needle: s.fullName.trim(),
        replacement: mappedAnon,
        wordBound: true,
      });
    }
    replacements.push({ needle: s.id, replacement: mappedAnon, wordBound: true });

    for (const part of s.fullName.split(/\s+/)) {
      const cleaned = part.trim();
      if (cleaned.length >= 3) {
        const owners = tokenOwners.get(cleaned.toLowerCase());
        replacements.push({
          needle: cleaned,
          replacement: owners && owners.size === 1 ? mappedAnon : '[Schüler]',
          wordBound: true,
        });
      }
    }

    if (s.homeStreet.trim().length >= 3) {
      replacements.push({ needle: s.homeStreet.trim(), replacement: '[Adresse]', wordBound: false });
    }
    if (s.homePostalCode.trim().length >= 4) {
      replacements.push({ needle: s.homePostalCode.trim(), replacement: '[PLZ]', wordBound: true });
    }
    if (s.homeCity.trim().length >= 3) {
      replacements.push({ needle: s.homeCity.trim(), replacement: '[Ort]', wordBound: true });
    }
    if (s.phone?.trim()) {
      replacements.push({ needle: s.phone.trim(), replacement: '[Telefon]', wordBound: false });
    }
    if (s.email?.trim()) {
      replacements.push({ needle: s.email.trim(), replacement: '[E-Mail]', wordBound: false });
    }
    for (const loc of s.savedLocations ?? []) {
      const mappedLoc = session.studentLocationByRealId[loc.id];
      const replacement = mappedLoc
        ? `${mappedLoc.anonId} (${mappedLoc.categoryLabelDe})`
        : mappedAnon;
      if (loc.street.trim().length >= 3) {
        replacements.push({ needle: loc.street.trim(), replacement, wordBound: false });
      }
      if (loc.postalCode.trim().length >= 4) {
        replacements.push({ needle: loc.postalCode.trim(), replacement: '[PLZ]', wordBound: true });
      }
      if (loc.city.trim().length >= 3) {
        replacements.push({ needle: loc.city.trim(), replacement: '[Ort]', wordBound: true });
      }
      if (loc.label.trim().length >= 4 && !loc.isDefaultHome) {
        replacements.push({ needle: loc.label.trim(), replacement, wordBound: false });
      }
    }
    for (const avail of s.availabilities) {
      if (avail.pickupOverrideAddress?.trim() && avail.pickupOverrideAddress.trim().length >= 4) {
        replacements.push({
          needle: avail.pickupOverrideAddress.trim(),
          replacement: '[Abholort]',
          wordBound: false,
        });
      }
      if (avail.pickupAdhocAddress?.trim() && avail.pickupAdhocAddress.trim().length >= 4) {
        replacements.push({
          needle: avail.pickupAdhocAddress.trim(),
          replacement: '[Abholort]',
          wordBound: false,
        });
      }
      if (avail.dropoffAdhocAddress?.trim() && avail.dropoffAdhocAddress.trim().length >= 4) {
        replacements.push({
          needle: avail.dropoffAdhocAddress.trim(),
          replacement: '[Zielort]',
          wordBound: false,
        });
      }
    }
  }

  for (const sp of specialLocations) {
    const mapped = session.specialLocationByRealId[sp.id];
    const replacement = mapped ? `Sonderort ${mapped.anonId}` : '[Sonderort]';
    if (sp.label.trim().length >= 3) {
      replacements.push({ needle: sp.label.trim(), replacement, wordBound: false });
    }
    if (sp.street.trim().length >= 3) {
      replacements.push({ needle: sp.street.trim(), replacement, wordBound: false });
    }
    if (sp.postalCode.trim().length >= 4) {
      replacements.push({ needle: sp.postalCode.trim(), replacement: '[PLZ]', wordBound: true });
    }
    if (sp.city.trim().length >= 3) {
      replacements.push({ needle: sp.city.trim(), replacement: '[Ort]', wordBound: true });
    }
  }

  for (const b of branches) {
    const mappedAnon = session.branchByRealId[b.id]?.anonId ?? 'F1';
    if (b.name.trim()) {
      replacements.push({
        needle: b.name.trim(),
        replacement: `Filiale ${mappedAnon}`,
        wordBound: true,
      });
      const baseBranch = b.name.replace(/\s*\([^)]*\)\s*/g, ' ').trim();
      if (baseBranch.length >= 4 && baseBranch !== b.name.trim()) {
        replacements.push({
          needle: baseBranch,
          replacement: `Filiale ${mappedAnon}`,
          wordBound: true,
        });
      }
    }
    replacements.push({ needle: b.id, replacement: mappedAnon, wordBound: true });
    if (b.street.trim().length >= 3) {
      replacements.push({ needle: b.street.trim(), replacement: '[Filialadresse]', wordBound: false });
    }
    if (b.postalCode.trim().length >= 4) {
      replacements.push({ needle: b.postalCode.trim(), replacement: '[PLZ]', wordBound: true });
    }
    if (b.city.trim().length >= 3) {
      replacements.push({ needle: b.city.trim(), replacement: '[Ort]', wordBound: true });
    }
  }

  for (const v of vehicles) {
    if (
      v.label.trim() &&
      v.code.trim() &&
      v.label.trim().toLowerCase() !== v.code.trim().toLowerCase()
    ) {
      replacements.push({
        needle: v.label.trim(),
        replacement: v.code.trim(),
        wordBound: false,
      });
    }
  }

  for (const custom of session.customLocations) {
    if (custom.realLabel.trim().length >= 3) {
      replacements.push({
        needle: custom.realLabel.trim(),
        replacement: `Sonderort ${custom.anonId}`,
        wordBound: false,
      });
    }
    if (custom.realAddress.trim().length >= 4) {
      replacements.push({
        needle: custom.realAddress.trim(),
        replacement: `Sonderort ${custom.anonId}`,
        wordBound: false,
      });
    }
  }

  for (const v of vehicles) {
    if (v.homeLocation?.trim() && v.homeLocation.trim().length >= 4) {
      replacements.push({
        needle: v.homeLocation.trim(),
        replacement: '[Fahrzeugstandort]',
        wordBound: false,
      });
    }
  }

  const seen = new Set<string>();
  const unique = replacements
    .filter((item) => {
      const k = item.needle.toLowerCase();
      if (!k || seen.has(k)) return false;
      seen.add(k);
      return true;
    })
    .sort((a, b) => b.needle.length - a.needle.length);

  let out = text;
  for (const { needle, replacement, wordBound } of unique) {
    const escaped = escapeRegExp(needle);
    const pattern = wordBound
      ? new RegExp(`(?<![A-Za-zÀ-ÿ0-9_])${escaped}(?![A-Za-zÀ-ÿ0-9_])`, 'gi')
      : new RegExp(escaped, 'gi');
    out = out.replace(pattern, replacement);
  }

  out = out.replace(/\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g, '[E-Mail]');
  out = out.replace(/(?:\+?\d[\d\s\-/()]{6,}\d)/g, '[Telefon]');

  return out;
}

export function resolveRealStudentId(
  rawId: string,
  session: AnonymizationSession,
): string {
  const upper = rawId.trim().toUpperCase();
  return session.studentByAnonId[upper]?.realId ?? rawId.trim();
}

export function resolveRealBranchId(
  rawId: string | undefined,
  session: AnonymizationSession,
): string | undefined {
  if (!rawId) return undefined;
  const upper = rawId.trim().toUpperCase();
  return session.branchByAnonId[upper]?.realId ?? rawId.trim();
}

export function resolveRealVehicleFromAnon(
  rawId: string | undefined,
  session: AnonymizationSession,
): AnonymizedVehicleEntry | undefined {
  if (!rawId) return undefined;
  const upper = rawId.trim().toUpperCase();
  return session.vehicleByAnonId[upper];
}

export function resolveVehicleFromCodeOrAnon(
  rawCodeOrId: string | undefined,
  session: AnonymizationSession,
  vehicles: VehicleDto[],
): VehicleDto | undefined {
  if (!rawCodeOrId?.trim()) return undefined;
  const byCode = matchVehicleByCode(vehicles, rawCodeOrId);
  if (byCode) return byCode;
  const byAnon = resolveRealVehicleFromAnon(rawCodeOrId, session);
  if (byAnon) {
    return vehicles.find((v) => v.id === byAnon.realId);
  }
  return undefined;
}

export function resolveRealLockedRideId(
  rawId: string | null | undefined,
  session: AnonymizationSession,
): string | null {
  if (!rawId?.trim()) return null;
  const trimmed = rawId.trim();
  const upper = trimmed.toUpperCase();
  if (session.lockedRideByAnonId[upper]) {
    return session.lockedRideByAnonId[upper].realId;
  }
  if (session.lockedRideByRealId[trimmed]) {
    return trimmed;
  }
  return null;
}

export function deanonymizeText(
  text: string,
  session: AnonymizationSession,
): string {
  if (!text) return text;

  const pairs: Array<{ token: string; replacement: string }> = [];

  for (const lr of session.lockedRides) {
    pairs.push({
      token: lr.anonId,
      replacement: `Fixtermin ${lr.startTime}–${lr.endTime}`,
    });
  }

  for (const s of session.students) {
    pairs.push({ token: `${s.anonId}_HOME (Wohnort)`, replacement: `Wohnort ${s.realName}` });
    pairs.push({ token: `${s.anonId}_HOME`, replacement: `Wohnort ${s.realName}` });
    pairs.push({ token: `Wohnort ${s.anonId}`, replacement: `Wohnort ${s.realName}` });
    pairs.push({ token: `Schüler ${s.anonId}`, replacement: s.realName });
    pairs.push({ token: `Schueler ${s.anonId}`, replacement: s.realName });
    pairs.push({ token: s.anonId, replacement: s.realName });
  }

  for (const sl of session.studentLocations) {
    pairs.push({
      token: `${sl.anonId} (${sl.categoryLabelDe})`,
      replacement: sl.realLabel,
    });
    pairs.push({
      token: sl.anonId,
      replacement: sl.realLabel,
    });
  }

  for (const b of session.branches) {
    pairs.push({ token: `Filiale ${b.anonId}`, replacement: b.realName });
    pairs.push({ token: b.anonId, replacement: b.realName });
  }

  for (const v of session.vehicles) {
    pairs.push({ token: `Fahrzeug ${v.anonId}`, replacement: v.realCode });
    pairs.push({ token: v.anonId, replacement: v.realCode });
  }

  for (const c of session.customLocations) {
    pairs.push({ token: `Sonderort ${c.anonId}`, replacement: c.realLabel });
    pairs.push({ token: c.anonId, replacement: c.realLabel });
  }

  if (session.hasInstructorHome && session.instructorHomeAnonId) {
    pairs.push({
      token: `Wohnort ${session.instructorHomeAnonId}`,
      replacement: 'Wohnort Fahrlehrer',
    });
    pairs.push({
      token: session.instructorHomeAnonId,
      replacement: 'Wohnort Fahrlehrer',
    });
  }

  if (session.endOfDayAnchorAnonId) {
    pairs.push({
      token: session.endOfDayAnchorAnonId,
      replacement: 'Feierabend-Anker',
    });
  }

  pairs.sort((a, b) => b.token.length - a.token.length);

  let out = text;
  for (const { token, replacement } of pairs) {
    const escaped = escapeRegExp(token);
    const re = new RegExp(`(?<![A-Za-z0-9_])${escaped}(?![A-Za-z0-9_])`, 'gi');
    out = out.replace(re, replacement);
  }
  return out;
}

const LEGACY_CUSTOM_UUID_TEST_RE =
  /Abholort\s+[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;
const LEGACY_CUSTOM_UUID_REPLACE_RE =
  /Abholort\s+[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi;

export function sanitizeLegacyCustomLabel(
  label: string,
  fallbackAddress: string,
): string {
  const cleanAddr = fallbackAddress.trim();
  if (cleanAddr && LEGACY_CUSTOM_UUID_TEST_RE.test(label)) {
    return cleanAddr;
  }
  return label;
}

export function sanitizeLegacyCustomNote(
  note: string | null,
  pickupAddress: string,
  dropoffAddress: string,
): string | null {
  if (!note || !LEGACY_CUSTOM_UUID_TEST_RE.test(note)) {
    return note;
  }
  const replacement = pickupAddress.trim() || dropoffAddress.trim();
  if (!replacement) {
    return note;
  }
  return note.replace(LEGACY_CUSTOM_UUID_REPLACE_RE, replacement);
}

function buildGenericNonPiiLocationLabels(): Set<string> {
  const labels = new Set<string>([
    'filiale',
    'depot',
    'standort',
    'parkplatz',
    'ladeort',
    'werkstatt',
    'zentrum',
    'büro',
    'zuhause',
    'heimat',
    'arbeit',
    'berufsschule',
    'prüfungszentrum',
    'pruefstelle',
    'uebungsplatz',
    'tüv',
    'dekra',
    'tüv/dekra',
    'übergabeort',
    'abholort',
    'zielort',
    'basis',
  ]);
  for (const val of [
    ...Object.values(SPECIAL_LOCATION_CATEGORY_ANON_LABELS),
    ...Object.values(STUDENT_LOCATION_CATEGORY_ANON_LABELS),
  ]) {
    const clean = val.trim().toLowerCase();
    if (!clean) continue;
    labels.add(clean);
    for (const part of clean.split('/')) {
      const trimmedPart = part.trim();
      if (trimmedPart) labels.add(trimmedPart);
    }
  }
  return labels;
}

export const GENERIC_NON_PII_LOCATION_LABELS: ReadonlySet<string> =
  buildGenericNonPiiLocationLabels();

/**
 * Returns true if `raw` is a generic non-PII category/place word that also
 * appears intentionally inside anonymized prompt schemas or system instructions.
 */
export function isGenericNonPiiLocationLabel(raw: string): boolean {
  return GENERIC_NON_PII_LOCATION_LABELS.has(raw.trim().toLowerCase());
}

export function findLeakedStudentPii(
  text: string,
  students: StudentDto[],
  branches: BranchDto[],
  _vehicles: VehicleDto[] = [],
  instructorProfile?: InstructorProfileDto | null,
  specialLocations: SpecialLocationDto[] = [],
): string[] {
  const leaks: string[] = [];
  const lower = text.toLowerCase();

  if (instructorProfile) {
    if (
      instructorProfile.homeStreet.trim().length >= 4 &&
      lower.includes(instructorProfile.homeStreet.trim().toLowerCase())
    ) {
      leaks.push(`instructor.street:${instructorProfile.homeStreet}`);
    }
    if (instructorProfile.homePostalCode.trim()) {
      const re = new RegExp(`\\b${escapeRegExp(instructorProfile.homePostalCode.trim())}\\b`);
      if (re.test(text)) leaks.push(`instructor.postalCode:${instructorProfile.homePostalCode}`);
    }
    if (instructorProfile.homeCity.trim().length >= 3) {
      const re = new RegExp(
        `(?<![A-Za-zÀ-ÿ0-9_])${escapeRegExp(instructorProfile.homeCity.trim())}(?![A-Za-zÀ-ÿ0-9_])`,
        'i',
      );
      if (re.test(text)) leaks.push(`instructor.city:${instructorProfile.homeCity}`);
    }
    if (
      instructorProfile.endOfDayAnchorAddress?.trim() &&
      instructorProfile.endOfDayAnchorAddress.trim().length >= 5 &&
      lower.includes(instructorProfile.endOfDayAnchorAddress.trim().toLowerCase())
    ) {
      leaks.push(`instructor.endOfDayAnchor:${instructorProfile.endOfDayAnchorAddress.trim()}`);
    }
  }

  for (const s of students) {
    if (s.fullName.trim() && lower.includes(s.fullName.trim().toLowerCase())) {
      leaks.push(`student.name:${s.fullName}`);
    }
    for (const part of s.fullName.split(/\s+/)) {
      const p = part.trim();
      if (p.length >= 3) {
        const re = new RegExp(
          `(?<![A-Za-zÀ-ÿ0-9_])${escapeRegExp(p)}(?![A-Za-zÀ-ÿ0-9_])`,
          'i',
        );
        if (re.test(text)) leaks.push(`student.namePart:${p}`);
      }
    }
    if (s.homeStreet.trim().length >= 4 && lower.includes(s.homeStreet.trim().toLowerCase())) {
      leaks.push(`student.street:${s.homeStreet}`);
    }
    if (s.homePostalCode.trim()) {
      const re = new RegExp(`\\b${escapeRegExp(s.homePostalCode.trim())}\\b`);
      if (re.test(text)) leaks.push(`student.postalCode:${s.homePostalCode}`);
    }
    if (s.homeCity.trim().length >= 3) {
      const re = new RegExp(
        `(?<![A-Za-zÀ-ÿ0-9_])${escapeRegExp(s.homeCity.trim())}(?![A-Za-zÀ-ÿ0-9_])`,
        'i',
      );
      if (re.test(text)) leaks.push(`student.city:${s.homeCity}`);
    }
    if (s.phone?.trim() && lower.includes(s.phone.trim().toLowerCase())) {
      leaks.push(`student.phone:${s.phone}`);
    }
    if (s.email?.trim() && lower.includes(s.email.trim().toLowerCase())) {
      leaks.push(`student.email:${s.email}`);
    }
    if (s.notes?.trim() && s.notes.trim().length >= 5 && lower.includes(s.notes.trim().toLowerCase())) {
      leaks.push(`student.notes:${s.notes}`);
    }
    for (const loc of s.savedLocations ?? []) {
      if (loc.street.trim().length >= 4 && lower.includes(loc.street.trim().toLowerCase())) {
        leaks.push(`student.savedLocationStreet:${loc.street}`);
      }
      if (loc.postalCode.trim()) {
        const re = new RegExp(`\\b${escapeRegExp(loc.postalCode.trim())}\\b`);
        if (re.test(text)) leaks.push(`student.savedLocationPostal:${loc.postalCode}`);
      }
      if (loc.city.trim().length >= 3) {
        const re = new RegExp(
          `(?<![A-Za-zÀ-ÿ0-9_])${escapeRegExp(loc.city.trim())}(?![A-Za-zÀ-ÿ0-9_])`,
          'i',
        );
        if (re.test(text)) leaks.push(`student.savedLocationCity:${loc.city}`);
      }
      if (
        !loc.isDefaultHome &&
        loc.label.trim().length >= 4 &&
        !isGenericNonPiiLocationLabel(loc.label) &&
        lower.includes(loc.label.trim().toLowerCase())
      ) {
        leaks.push(`student.savedLocationLabel:${loc.label}`);
      }
    }
    for (const avail of s.availabilities) {
      if (
        avail.pickupOverrideAddress?.trim() &&
        avail.pickupOverrideAddress.trim().length >= 4 &&
        lower.includes(avail.pickupOverrideAddress.trim().toLowerCase())
      ) {
        leaks.push(`student.pickupOverride:${avail.pickupOverrideAddress}`);
      }
      if (
        avail.pickupAdhocAddress?.trim() &&
        avail.pickupAdhocAddress.trim().length >= 4 &&
        lower.includes(avail.pickupAdhocAddress.trim().toLowerCase())
      ) {
        leaks.push(`student.pickupAdhoc:${avail.pickupAdhocAddress}`);
      }
      if (
        avail.dropoffAdhocAddress?.trim() &&
        avail.dropoffAdhocAddress.trim().length >= 4 &&
        lower.includes(avail.dropoffAdhocAddress.trim().toLowerCase())
      ) {
        leaks.push(`student.dropoffAdhoc:${avail.dropoffAdhocAddress}`);
      }
      if (
        avail.note?.trim() &&
        avail.note.trim().length >= 4 &&
        lower.includes(avail.note.trim().toLowerCase())
      ) {
        leaks.push(`student.availNote:${avail.note}`);
      }
    }
  }

  for (const sp of specialLocations) {
    if (
      sp.label.trim().length >= 4 &&
      !isGenericNonPiiLocationLabel(sp.label) &&
      lower.includes(sp.label.trim().toLowerCase())
    ) {
      leaks.push(`specialLocation.label:${sp.label}`);
    }
    if (sp.street.trim().length >= 4 && lower.includes(sp.street.trim().toLowerCase())) {
      leaks.push(`specialLocation.street:${sp.street}`);
    }
  }

  for (const b of branches) {
    if (
      b.name.trim() &&
      !isGenericNonPiiLocationLabel(b.name) &&
      lower.includes(b.name.trim().toLowerCase())
    ) {
      leaks.push(`branch.name:${b.name}`);
    }
    if (b.street.trim().length >= 4 && lower.includes(b.street.trim().toLowerCase())) {
      leaks.push(`branch.street:${b.street}`);
    }
  }

  for (const v of _vehicles) {
    const loc = v.homeLocation?.trim();
    if (
      loc &&
      loc.length >= 5 &&
      !isGenericNonPiiLocationLabel(loc) &&
      loc.toLowerCase() !== v.code.trim().toLowerCase() &&
      lower.includes(loc.toLowerCase())
    ) {
      leaks.push(`vehicle.homeLocation:${v.homeLocation}`);
    }
  }

  return Array.from(new Set(leaks));
}
