import type {
  BranchDto,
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

export function computeVehicleLiveLocations(params: {
  vehicles: VehicleDto[];
  schoolLessons: PlannedRideDto[];
  vehicleBlockedPeriods?: VehicleBlockedPeriodDto[];
  vehicleAvailabilityRules?: VehicleAvailabilityRuleDto[];
  branches: BranchDto[];
  specialLocations?: SpecialLocationDto[];
  instructors?: SchoolInstructorSummaryDto[];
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
  const studentMap = new Map((params.students ?? []).map((s) => [s.id, s]));

  const defaultBranch =
    params.branches.find((b) => b.isActive && b.isDefaultStart) ??
    params.branches.find((b) => b.isActive) ??
    params.branches[0] ??
    null;

  const dayRidesAll = params.schoolLessons
    .filter((r) => r.date === dateIso && isRideActiveStatus(r.status))
    .sort((a, b) => timeToMinutes(a.startTime) - timeToMinutes(b.startTime));

  const blockers = params.vehicleBlockedPeriods ?? [];
  const rules = params.vehicleAvailabilityRules ?? [];

  const result: VehicleLiveLocationDto[] = params.vehicles
    .filter((v) => v.isActive)
    .map((v) => {
      const homeBranch = v.homeBranchId ? branchMap.get(v.homeBranchId) ?? null : null;
      const depotBranch = homeBranch ?? defaultBranch;
      const depotLabel =
        v.homeLocation?.trim() ||
        homeBranch?.name ||
        defaultBranch?.name ||
        'Stellplatz / Filiale';
      const depotAddress =
        buildBranchAddress(depotBranch) || (v.homeLocation?.trim() || null);
      const depotLat = depotBranch?.lat ?? null;
      const depotLng = depotBranch?.lng ?? null;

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

      // Tagesend-Standort berechnen
      let eodLabel = depotLabel;
      let eodAddress = depotAddress;
      let eodLat = depotLat;
      let eodLng = depotLng;
      let eodExpectedAt: string | null = null;
      let eodInstructorName: string | null = v.defaultInstructorName ?? null;

      if (lastDayRide) {
        eodLabel =
          lastDayRide.dropoffLabel?.trim() ||
          lastDayRide.dropoffAddress?.trim() ||
          depotLabel;
        eodAddress = lastDayRide.dropoffAddress?.trim() || eodLabel;
        eodLat = lastDayRide.dropoffLat ?? null;
        eodLng = lastDayRide.dropoffLng ?? null;
        eodExpectedAt = lastDayRide.endTime;
        eodInstructorName = buildInstructorDisplayName(
          lastDayRide.instructorId,
          lastDayRide.instructorName,
          instructorMap,
        );
      }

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
        locationLabel =
          lastEndedRide.dropoffLabel?.trim() ||
          lastEndedRide.dropoffAddress?.trim() ||
          depotLabel;
        locationAddress = lastEndedRide.dropoffAddress?.trim() || locationLabel;
        lat = lastEndedRide.dropoffLat ?? null;
        lng = lastEndedRide.dropoffLng ?? null;
        statusLabel = `Geparkt / Frei seit ${freeAt} Uhr an ${locationLabel}`;
      } else {
        status = 'parked';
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
        },
      };
    });

  return {
    date: dateIso,
    atTime,
    vehicles: result,
  };
}
