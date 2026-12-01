import type {
  BranchDto,
  ExternalVehicleBusySlot,
  InstructorProfileDto,
  LicenseClass,
  PlannedRideDto,
  StudentDto,
  TransmissionType,
  VehicleDto,
  VehicleType,
  WorkRulesDto,
} from '../types.js';
import {
  branchToLocation,
  estimateLocationTravel,
  hasInstructorHomeAddress,
  instructorHomeToLocation,
  type LocationDescriptor,
  type RoadMatrix,
  studentHomeToLocation,
} from './distance.js';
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
  lockedRides: AnonymizedLockedRideEntry[];
  studentByRealId: Record<string, AnonymizedStudentEntry>;
  studentByAnonId: Record<string, AnonymizedStudentEntry>;
  branchByRealId: Record<string, AnonymizedBranchEntry>;
  branchByAnonId: Record<string, AnonymizedBranchEntry>;
  vehicleByRealId: Record<string, AnonymizedVehicleEntry>;
  vehicleByAnonId: Record<string, AnonymizedVehicleEntry>;
  customByKey: Record<string, AnonymizedCustomLocation>;
  customByAnonId: Record<string, AnonymizedCustomLocation>;
  lockedRideByRealId: Record<string, AnonymizedLockedRideEntry>;
  lockedRideByAnonId: Record<string, AnonymizedLockedRideEntry>;
  startAnonLabel: string;
  startLocationId: string;
  hasInstructorHome: boolean;
  instructorHomeAnonId: 'H1' | null;
}

export interface CreateAnonymizationSessionInput {
  instructorProfile?: InstructorProfileDto | null;
  branches: BranchDto[];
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

  const registerCustom = (
    label: string,
    address: string,
    lat?: number | null,
    lng?: number | null,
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
    };
    customLocations.push(entry);
    customByKey[key] = entry;
    customByAnonId[anonId] = entry;
  };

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
    for (const avail of s.availabilities) {
      const overrideAddr = avail.pickupOverrideAddress?.trim();
      if (overrideAddr) {
        registerCustom(
          overrideAddr,
          overrideAddr,
          avail.pickupOverrideLat ?? null,
          avail.pickupOverrideLng ?? null,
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

  return {
    students,
    branches,
    vehicles,
    customLocations,
    lockedRides,
    studentByRealId,
    studentByAnonId,
    branchByRealId,
    branchByAnonId,
    vehicleByRealId,
    vehicleByAnonId,
    customByKey,
    customByAnonId,
    lockedRideByRealId,
    lockedRideByAnonId,
    startAnonLabel: startAnonBranch ? `Filiale ${startAnonBranch.anonId}` : 'START',
    startLocationId: startAnonBranch ? startAnonBranch.anonId : 'START',
    hasInstructorHome,
    instructorHomeAnonId: hasInstructorHome ? 'H1' : null,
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
      `- Wohnort ${sEntry.anonId} (Cluster ${sEntry.clusterBranchAnonId}): Filialen [${
        branchDists || 'k.A.'
      }]; nächste Schüler [${peerDists || 'keine'}]${
        customDists ? `; Sonderorte [${customDists}]` : ''
      }`,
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
    for (const avail of s.availabilities) {
      if (avail.pickupOverrideAddress?.trim() && avail.pickupOverrideAddress.trim().length >= 4) {
        replacements.push({
          needle: avail.pickupOverrideAddress.trim(),
          replacement: '[Abholort]',
          wordBound: false,
        });
      }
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
    pairs.push({ token: `Wohnort ${s.anonId}`, replacement: `Wohnort ${s.realName}` });
    pairs.push({ token: `Schüler ${s.anonId}`, replacement: s.realName });
    pairs.push({ token: `Schueler ${s.anonId}`, replacement: s.realName });
    pairs.push({ token: s.anonId, replacement: s.realName });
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

export function findLeakedStudentPii(
  text: string,
  students: StudentDto[],
  branches: BranchDto[],
  _vehicles: VehicleDto[] = [],
  instructorProfile?: InstructorProfileDto | null,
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
    for (const avail of s.availabilities) {
      if (
        avail.pickupOverrideAddress?.trim() &&
        avail.pickupOverrideAddress.trim().length >= 4 &&
        lower.includes(avail.pickupOverrideAddress.trim().toLowerCase())
      ) {
        leaks.push(`student.pickupOverride:${avail.pickupOverrideAddress}`);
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

  for (const b of branches) {
    if (b.name.trim() && lower.includes(b.name.trim().toLowerCase())) {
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
      loc.toLowerCase() !== v.code.trim().toLowerCase() &&
      lower.includes(loc.toLowerCase())
    ) {
      leaks.push(`vehicle.homeLocation:${v.homeLocation}`);
    }
  }

  return Array.from(new Set(leaks));
}
