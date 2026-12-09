import type {
  BranchDto,
  InstructorProfileDto,
  PlannedRideDto,
  SchoolInstructorSummaryDto,
  SpecialLocationDto,
  StudentDto,
  VehicleAvailabilityRuleDto,
  VehicleBlockedPeriodDto,
  VehicleDto,
  VehicleLiveLocationDto,
  VehicleLiveLocationsResponse,
} from '../types.js';
import {
  berlinLocalToUtcDate,
  timeToMinutes,
  todayBerlinIso,
  utcDateToBerlinParts,
} from './dateUtils.js';
import { formatAddress } from './distance.js';
import { isRideActiveStatus } from './trainingRules.js';
import { getEffectiveVehicleAllowedWindowsForDate } from './vehicleAvailability.js';
import { VEHICLE_BLOCK_TYPE_LABELS } from './vehicleBlockers.js';

export function buildMapsNavigationUrl(
  address?: string | null,
  lat?: number | null,
  lng?: number | null,
): string | null {
  if (
    typeof lat === 'number' &&
    typeof lng === 'number' &&
    Number.isFinite(lat) &&
    Number.isFinite(lng)
  ) {
    return `https://www.google.com/maps/search/?api=1&query=${lat},${lng}`;
  }
  const clean = address?.trim();
  if (clean) {
    return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(clean)}`;
  }
  return null;
}

function buildBranchAddress(b: BranchDto | null | undefined): string | null {
  if (!b) return null;
  const formatted = formatAddress({
    street: b.street,
    postalCode: b.postalCode,
    city: b.city,
  });
  return formatted || b.name || null;
}

function buildStudentDisplayName(
  studentId: string,
  studentMap: Map<string, StudentDto>,
): string | null {
  const s = studentMap.get(studentId);
  return s?.fullName ?? null;
}

function buildInstructorDisplayName(
  instructorId: string | null | undefined,
  rideInstructorName: string | null | undefined,
  instructorMap: Map<string, SchoolInstructorSummaryDto>,
): string | null {
  if (rideInstructorName?.trim()) return rideInstructorName.trim();
  if (instructorId) {
    const found = instructorMap.get(instructorId);
    if (found?.fullName) return found.fullName;
  }
  return null;
}

interface ResolvedParkingLocation {
  label: string;
  address: string | null;
  lat: number | null;
  lng: number | null;
  locationType: 'branch' | 'instructor_home';
}

function hasProfileHomeAddress(profile: InstructorProfileDto | null | undefined): boolean {
  return Boolean(
    profile &&
      (profile.homeStreet.trim() ||
        profile.homePostalCode.trim() ||
        profile.homeCity.trim()),
  );
}

function buildProfileHomeAddress(profile: InstructorProfileDto): string | null {
  const formatted = formatAddress({
    street: profile.homeStreet,
    postalCode: profile.homePostalCode,
    city: profile.homeCity,
  });
  return formatted || null;
}

function resolveVehicleParkingLocation(params: {
  vehicle: VehicleDto;
  role: 'start' | 'end';
  instructorId: string | null | undefined;
  fallbackInstructorId?: string | null | undefined;
  instructorProfileMap: Map<string, InstructorProfileDto>;
  branchMap: Map<string, BranchDto>;
  defaultBranch: BranchDto | null;
}): ResolvedParkingLocation {
  const {
    vehicle,
    role,
    instructorId,
    fallbackInstructorId,
    instructorProfileMap,
    branchMap,
    defaultBranch,
  } = params;
  const findBranch = (id: string | null | undefined): BranchDto | null =>
    id ? branchMap.get(id) ?? null : null;

  const primaryProfile = instructorId
    ? instructorProfileMap.get(instructorId) ?? null
    : null;
  const fallbackProfile = fallbackInstructorId
    ? instructorProfileMap.get(fallbackInstructorId) ?? null
    : null;
  const homeBranch = findBranch(vehicle.homeBranchId);

  if (vehicle.usedPrivately) {
    if (
      role === 'end' &&
      primaryProfile?.endOfDayAnchorEnabled !== false &&
      primaryProfile?.endOfDayAnchorType === 'branch'
    ) {
      const explicitBranch =
        findBranch(primaryProfile.endOfDayAnchorBranchId) ?? homeBranch ?? defaultBranch;
      if (explicitBranch) {
        return {
          label: explicitBranch.name,
          address: buildBranchAddress(explicitBranch),
          lat: explicitBranch.lat ?? null,
          lng: explicitBranch.lng ?? null,
          locationType: 'branch',
        };
      }
    }

    const homeProfile = hasProfileHomeAddress(primaryProfile)
      ? primaryProfile
      : hasProfileHomeAddress(fallbackProfile)
        ? fallbackProfile
        : null;

    if (homeProfile) {
      const cleanName = homeProfile.fullName?.trim();
      return {
        label: cleanName ? `Wohnort ${cleanName}` : 'Wohnort Fahrlehrer',
        address: buildProfileHomeAddress(homeProfile),
        lat: homeProfile.homeLat ?? null,
        lng: homeProfile.homeLng ?? null,
        locationType: 'instructor_home',
      };
    }
  }

  const explicitAnchorBranch =
    role === 'end' &&
    !homeBranch &&
    primaryProfile?.endOfDayAnchorEnabled !== false &&
    primaryProfile?.endOfDayAnchorType === 'branch'
      ? findBranch(primaryProfile.endOfDayAnchorBranchId)
      : null;
  const chosenBranch = homeBranch ?? explicitAnchorBranch ?? defaultBranch;
  if (chosenBranch) {
    const label =
      homeBranch?.name ||
      (!explicitAnchorBranch && vehicle.homeLocation?.trim()) ||
      chosenBranch.name;
    return {
      label,
      address: buildBranchAddress(chosenBranch) || (vehicle.homeLocation?.trim() || null),
      lat: chosenBranch.lat ?? null,
      lng: chosenBranch.lng ?? null,
      locationType: 'branch',
    };
  }

  if (vehicle.homeLocation?.trim()) {
    const loc = vehicle.homeLocation.trim();
    return {
      label: loc,
      address: loc,
      lat: null,
      lng: null,
      locationType: 'branch',
    };
  }

  const fallbackHome = hasProfileHomeAddress(primaryProfile)
    ? primaryProfile
    : hasProfileHomeAddress(fallbackProfile)
      ? fallbackProfile
      : null;
  if (fallbackHome) {
    const cleanName = fallbackHome.fullName?.trim();
    return {
      label: cleanName ? `Wohnort ${cleanName}` : 'Wohnort Fahrlehrer',
      address: buildProfileHomeAddress(fallbackHome),
      lat: fallbackHome.homeLat ?? null,
      lng: fallbackHome.homeLng ?? null,
      locationType: 'instructor_home',
    };
  }

  return {
    label: 'Filiale / Stellplatz',
    address: null,
    lat: null,
    lng: null,
    locationType: 'branch',
  };
}

export function computeVehicleLiveLocations(params: {
  vehicles: VehicleDto[];
  schoolLessons: PlannedRideDto[];
  vehicleBlockedPeriods?: VehicleBlockedPeriodDto[];
  vehicleAvailabilityRules?: VehicleAvailabilityRuleDto[];
  branches: BranchDto[];
  specialLocations?: SpecialLocationDto[];
  instructors?: SchoolInstructorSummaryDto[];
  instructorProfiles?: InstructorProfileDto[];
  students?: StudentDto[];
  dateIso?: string;
  atTime?: string;
  now?: Date;
}): VehicleLiveLocationsResponse {
  const now = params.now ?? new Date();
  const berlinNow = utcDateToBerlinParts(now);
  const dateIso = params.dateIso?.trim() || berlinNow.date || todayBerlinIso(now);
  const atTime = params.atTime?.trim() || berlinNow.time;
  const atMin = timeToMinutes(atTime);
  const atUtc = berlinLocalToUtcDate(dateIso, atTime) ?? now;
  const atMs = atUtc.getTime();

  const branchMap = new Map(params.branches.map((b) => [b.id, b]));
  const specialMap = new Map((params.specialLocations ?? []).map((sp) => [sp.id, sp]));
  const instructorMap = new Map((params.instructors ?? []).map((i) => [i.id, i]));
  const instructorProfileMap = new Map(
    (params.instructorProfiles ?? []).map((p) => [p.id, p]),
  );
  const studentMap = new Map((params.students ?? []).map((s) => [s.id, s]));

  const defaultStartBranch =
    params.branches.find((b) => b.isActive && b.isDefaultStart) ??
    params.branches.find((b) => b.isActive) ??
    params.branches[0] ??
    null;
  const defaultEndBranch =
    params.branches.find((b) => b.isActive && b.isDefaultEnd) ??
    defaultStartBranch;

  const dayRidesAll = params.schoolLessons
    .filter((r) => r.date === dateIso && isRideActiveStatus(r.status))
    .sort((a, b) => timeToMinutes(a.startTime) - timeToMinutes(b.startTime));

  const blockers = params.vehicleBlockedPeriods ?? [];
  const rules = params.vehicleAvailabilityRules ?? [];

  const result: VehicleLiveLocationDto[] = params.vehicles
    .filter((v) => v.isActive)
    .map((v) => {
      const startParking = resolveVehicleParkingLocation({
        vehicle: v,
        role: 'start',
        instructorId: v.defaultInstructorId ?? v.instructorId ?? null,
        fallbackInstructorId: v.instructorId ?? null,
        instructorProfileMap,
        branchMap,
        defaultBranch: defaultStartBranch,
      });
      const depotLabel = startParking.label;
      const depotAddress = startParking.address;
      const depotLat = startParking.lat;
      const depotLng = startParking.lng;

      const vehicleRides = dayRidesAll.filter(
        (r) => r.vehicleId === v.id || r.secondaryVehicleId === v.id,
      );

      const activeBlocker = blockers.find((b) => {
        if (b.vehicleId !== v.id) return false;
        const bStart = new Date(b.startAt).getTime();
        const bEnd = new Date(b.endAt).getTime();
        return atMs >= bStart && atMs < bEnd;
      });

      const activeRide = vehicleRides.find((r) => {
        const sMin = timeToMinutes(r.startTime);
        const eMin = timeToMinutes(r.endTime);
        return atMin >= sMin && atMin < eMin;
      });

      const endedRides = vehicleRides.filter((r) => timeToMinutes(r.endTime) <= atMin);
      const lastEndedRide = endedRides[endedRides.length - 1] ?? null;
      const upcomingRides = vehicleRides.filter((r) => timeToMinutes(r.startTime) > atMin);
      const nextRide = upcomingRides[0] ?? null;
      const lastDayRide = vehicleRides[vehicleRides.length - 1] ?? null;

      // Tagesend-Standort: immer Filiale oder Fahrlehrer-Wohnort (niemals Bringort des letzten Schülers)
      const eodInstructorId =
        lastDayRide?.instructorId ?? v.defaultInstructorId ?? v.instructorId ?? null;
      const eodParking = resolveVehicleParkingLocation({
        vehicle: v,
        role: 'end',
        instructorId: eodInstructorId,
        fallbackInstructorId: v.defaultInstructorId ?? v.instructorId ?? null,
        instructorProfileMap,
        branchMap,
        defaultBranch: defaultEndBranch,
      });
      const eodLabel = eodParking.label;
      const eodAddress = eodParking.address;
      const eodLat = eodParking.lat;
      const eodLng = eodParking.lng;
      const eodLocationType = eodParking.locationType;
      const eodExpectedAt = lastDayRide ? lastDayRide.endTime : null;
      const eodInstructorName = lastDayRide
        ? buildInstructorDisplayName(
            lastDayRide.instructorId,
            lastDayRide.instructorName,
            instructorMap,
          )
        : v.defaultInstructorName ?? null;

      // Falls kein aktiver/beendeter Termin vorliegt: ggf. heutige vehicle_availability_rules Übergabeort
      let ruleHandoverLabel: string | null = null;
      let ruleHandoverAddress: string | null = null;
      let ruleHandoverLat: number | null = null;
      let ruleHandoverLng: number | null = null;
      let ruleInstructorName: string | null = v.defaultInstructorName ?? null;
      if (rules.length > 0 && v.availabilityMode === 'scheduled_windows') {
        const ownerCandidates = v.defaultInstructorId
          ? [v.defaultInstructorId]
          : Array.from(
              new Set(
                rules
                  .filter((r) => r.vehicleId === v.id && r.instructorId)
                  .map((r) => r.instructorId!),
              ),
            );
        for (const ownerId of ownerCandidates) {
          const eff = getEffectiveVehicleAllowedWindowsForDate({
            vehicle: v,
            rules,
            instructorId: ownerId,
            dateIso,
          });
          if (eff.length > 0) {
            const hm = eff[0];
            const hBranch = hm.handoverBranchId ? branchMap.get(hm.handoverBranchId) : null;
            const hSpec = hm.handoverSpecialLocationId
              ? specialMap.get(hm.handoverSpecialLocationId)
              : null;
            ruleHandoverLabel =
              hm.handoverLocationLabel ||
              hBranch?.name ||
              hSpec?.label ||
              null;
            ruleHandoverAddress = hBranch
              ? buildBranchAddress(hBranch)
              : hSpec
                ? formatAddress({
                    street: hSpec.street,
                    postalCode: hSpec.postalCode,
                    city: hSpec.city,
                  })
                : ruleHandoverLabel;
            ruleHandoverLat = hBranch?.lat ?? hSpec?.latitude ?? null;
            ruleHandoverLng = hBranch?.lng ?? hSpec?.longitude ?? null;
            ruleInstructorName = hm.instructorName ?? instructorMap.get(ownerId)?.fullName ?? ruleInstructorName;
            break;
          }
        }
      }

      let status: VehicleLiveLocationDto['status'] = 'parked';
      let parkingReason: VehicleLiveLocationDto['parkingReason'] = null;
      let statusLabel = '';
      let currentInstructorId: string | null = v.defaultInstructorId ?? null;
      let currentInstructorName: string | null = v.defaultInstructorName ?? null;
      let currentStudentName: string | null = null;
      let currentRideId: string | null = null;
      let currentRideStartTime: string | null = null;
      let currentRideEndTime: string | null = null;
      let isSecondaryRole = false;
      let freeAt: string | null = atTime;
      let locationLabel = depotLabel;
      let locationAddress = depotAddress;
      let lat: number | null = depotLat;
      let lng: number | null = depotLng;
      let blockerType: VehicleLiveLocationDto['blockerType'] = null;
      let blockerNotes: string | null = null;

      if (activeBlocker) {
        status = 'blocked';
        parkingReason = 'blocker';
        blockerType = activeBlocker.blockType;
        blockerNotes = activeBlocker.notes ?? null;
        const bTypeLabel =
          VEHICLE_BLOCK_TYPE_LABELS[activeBlocker.blockType] ?? activeBlocker.blockType;
        const bEndParts = utcDateToBerlinParts(new Date(activeBlocker.endAt));
        freeAt = bEndParts.date === dateIso ? bEndParts.time : `${bEndParts.date} ${bEndParts.time}`;
        const blkBranch = activeBlocker.locationBranchId
          ? branchMap.get(activeBlocker.locationBranchId) ?? null
          : null;
        locationLabel =
          activeBlocker.locationLabel?.trim() ||
          blkBranch?.name ||
          bTypeLabel;
        locationAddress = buildBranchAddress(blkBranch) || locationLabel;
        lat = blkBranch?.lat ?? depotLat;
        lng = blkBranch?.lng ?? depotLng;
        currentInstructorId = null;
        currentInstructorName = null;
        statusLabel = `In ${bTypeLabel} (${locationLabel}, frei ab ${freeAt} Uhr)`;
      } else if (activeRide) {
        status = 'in_ride';
        parkingReason = null;
        currentRideId = activeRide.id;
        currentRideStartTime = activeRide.startTime;
        currentRideEndTime = activeRide.endTime;
        isSecondaryRole = activeRide.secondaryVehicleId === v.id && activeRide.vehicleId !== v.id;
        currentInstructorId = activeRide.instructorId;
        currentInstructorName = buildInstructorDisplayName(
          activeRide.instructorId,
          activeRide.instructorName,
          instructorMap,
        );
        currentStudentName = buildStudentDisplayName(activeRide.studentId, studentMap);
        freeAt = activeRide.endTime;
        locationLabel =
          activeRide.dropoffLabel?.trim() ||
          activeRide.dropoffAddress?.trim() ||
          depotLabel;
        locationAddress = activeRide.dropoffAddress?.trim() || locationLabel;
        lat = activeRide.dropoffLat ?? null;
        lng = activeRide.dropoffLng ?? null;
        statusLabel = `In Fahrt mit ${currentInstructorName ?? 'Fahrlehrer'}${
          currentStudentName ? ` / ${currentStudentName}` : ''
        } (Ziel: ${locationLabel}, voraussichtlich frei ab ${freeAt} Uhr)`;
      } else if (lastEndedRide) {
        status = 'parked';
        currentInstructorId = lastEndedRide.instructorId;
        currentInstructorName = buildInstructorDisplayName(
          lastEndedRide.instructorId,
          lastEndedRide.instructorName,
          instructorMap,
        );
        freeAt = lastEndedRide.endTime;
        const isDayShiftEnded = !nextRide;
        const isInstructorHandoverShiftEnd = Boolean(
          nextRide &&
            nextRide.instructorId !== lastEndedRide.instructorId &&
            !upcomingRides.some((r) => r.instructorId === lastEndedRide.instructorId),
        );

        if (isDayShiftEnded) {
          parkingReason = 'shift_end';
          locationLabel = eodParking.label;
          locationAddress = eodParking.address;
          lat = eodParking.lat;
          lng = eodParking.lng;
          statusLabel = `Schichtende · Geparkt seit ${freeAt} Uhr an ${locationLabel}`;
        } else if (isInstructorHandoverShiftEnd) {
          if (ruleHandoverLabel) {
            parkingReason = 'handover';
            locationLabel = ruleHandoverLabel;
            locationAddress = ruleHandoverAddress;
            lat = ruleHandoverLat;
            lng = ruleHandoverLng;
          } else {
            const handoverParking = resolveVehicleParkingLocation({
              vehicle: v,
              role: 'end',
              instructorId: lastEndedRide.instructorId,
              fallbackInstructorId: v.defaultInstructorId ?? v.instructorId ?? null,
              instructorProfileMap,
              branchMap,
              defaultBranch: defaultEndBranch,
            });
            parkingReason = 'shift_end';
            locationLabel = handoverParking.label;
            locationAddress = handoverParking.address;
            lat = handoverParking.lat;
            lng = handoverParking.lng;
          }
          statusLabel = `Schichtende · Frei ab ${freeAt} Uhr an ${locationLabel} (Übergabe)`;
        } else {
          parkingReason = 'between_rides';
          locationLabel =
            lastEndedRide.dropoffLabel?.trim() ||
            lastEndedRide.dropoffAddress?.trim() ||
            depotLabel;
          locationAddress = lastEndedRide.dropoffAddress?.trim() || locationLabel;
          lat = lastEndedRide.dropoffLat ?? null;
          lng = lastEndedRide.dropoffLng ?? null;
          statusLabel = `Geparkt / Frei seit ${freeAt} Uhr an ${locationLabel}`;
        }
      } else {
        status = 'parked';
        parkingReason = ruleHandoverLabel ? 'handover' : 'depot';
        freeAt = nextRide ? `bis ${nextRide.startTime}` : null;
        if (ruleHandoverLabel) {
          locationLabel = ruleHandoverLabel;
          locationAddress = ruleHandoverAddress;
          lat = ruleHandoverLat;
          lng = ruleHandoverLng;
          currentInstructorName = ruleInstructorName;
        }
        statusLabel = nextRide
          ? `Geparkt / Frei bis ${nextRide.startTime} Uhr an ${locationLabel}`
          : `Geparkt / Frei an ${locationLabel}`;
      }

      const nextInstructorName = nextRide
        ? buildInstructorDisplayName(
            nextRide.instructorId,
            nextRide.instructorName,
            instructorMap,
          )
        : null;

      return {
        vehicleId: v.id,
        code: v.code,
        label: v.label,
        vehicleType: v.vehicleType,
        transmission: v.transmission,
        color: v.color,
        requiresPairedVehicle: Boolean(v.requiresPairedVehicle),
        pairedVehicleCode: v.pairedVehicleCode ?? null,
        status,
        parkingReason,
        statusLabel,
        currentInstructorId,
        currentInstructorName,
        currentStudentName,
        currentRideId,
        currentRideStartTime,
        currentRideEndTime,
        isSecondaryRole,
        freeAt,
        locationLabel,
        locationAddress,
        lat,
        lng,
        navigationUrl: buildMapsNavigationUrl(locationAddress || locationLabel, lat, lng),
        blockerType,
        blockerNotes,
        nextRideStartTime: nextRide?.startTime ?? null,
        nextInstructorName,
        nextPickupLabel: nextRide?.pickupLabel || nextRide?.pickupAddress || null,
        endOfDayLocation: {
          label: eodLabel,
          address: eodAddress,
          lat: eodLat,
          lng: eodLng,
          expectedAt: eodExpectedAt,
          instructorName: eodInstructorName,
          navigationUrl: buildMapsNavigationUrl(eodAddress || eodLabel, eodLat, eodLng),
          locationType: eodLocationType,
        },
      };
    });

  return {
    date: dateIso,
    atTime,
    vehicles: result,
  };
}
