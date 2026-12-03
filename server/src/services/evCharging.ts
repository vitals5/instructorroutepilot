import type {
  BranchDto,
  ExternalVehicleBusySlot,
  PlannedRideDto,
  VehicleDto,
} from '../types.js';
import { timeToMinutes } from './dateUtils.js';
import { branchToLocation, type LocationDescriptor } from './distance.js';
import { isRideActiveStatus } from './trainingRules.js';

export function getEffectiveEvMaxDriveMinutes(
  vehicle: Pick<
    VehicleDto,
    'isElectric' | 'maxConsecutiveDriveMinutes' | 'electricSeasonProfile'
  > | null | undefined,
): number {
  if (
    !vehicle?.isElectric ||
    vehicle.maxConsecutiveDriveMinutes === null ||
    vehicle.maxConsecutiveDriveMinutes === undefined ||
    vehicle.maxConsecutiveDriveMinutes <= 0
  ) {
    return 0;
  }
  if (vehicle.electricSeasonProfile === 'winter') {
    return Math.max(45, Math.round(vehicle.maxConsecutiveDriveMinutes * 0.8));
  }
  return vehicle.maxConsecutiveDriveMinutes;
}

export function getEffectiveEvChargeDurationMinutes(
  vehicle: Pick<VehicleDto, 'isElectric' | 'requiredChargeDurationMinutes'> | null | undefined,
): number {
  if (!vehicle?.isElectric) return 0;
  if (
    vehicle.requiredChargeDurationMinutes !== null &&
    vehicle.requiredChargeDurationMinutes !== undefined &&
    vehicle.requiredChargeDurationMinutes > 0
  ) {
    return vehicle.requiredChargeDurationMinutes;
  }
  return 30;
}

export function resolveEvChargingLocation(
  vehicle: VehicleDto,
  branches: BranchDto[],
): {
  label: string;
  branchId: string | null;
  location: LocationDescriptor | null;
} {
  const pref = vehicle.preferredChargingLocation?.trim() || '';
  if (pref) {
    const byId = branches.find((b) => b.id === pref);
    if (byId) {
      return {
        label: `Filiale ${byId.name}`,
        branchId: byId.id,
        location: branchToLocation(byId),
      };
    }
    const byName = branches.find(
      (b) => b.name.trim().toLowerCase() === pref.toLowerCase(),
    );
    if (byName) {
      return {
        label: `Filiale ${byName.name}`,
        branchId: byName.id,
        location: branchToLocation(byName),
      };
    }
    return {
      label: pref,
      branchId: null,
      location: {
        label: pref,
        addressText: pref,
      },
    };
  }

  if (vehicle.homeBranchId) {
    const homeBranch = branches.find((b) => b.id === vehicle.homeBranchId);
    if (homeBranch) {
      return {
        label: `Filiale ${homeBranch.name}`,
        branchId: homeBranch.id,
        location: branchToLocation(homeBranch),
      };
    }
  }

  return {
    label: vehicle.homeLocation?.trim() || 'Ladeort / Filiale',
    branchId: null,
    location: null,
  };
}

export interface EvChargeViolation {
  rideId: string;
  date: string;
  vehicleId: string;
  vehicleCode: string;
  cumulativeDriveMin: number;
  effectiveMaxDriveMinutes: number;
  requiredChargeDurationMinutes: number;
  isProposedAi: boolean;
  isColleagueSlot: boolean;
}

interface EvDriveSegment {
  id: string;
  startMin: number;
  endMin: number;
  durationMin: number;
  isProposedAi: boolean;
  isColleagueSlot: boolean;
}

export function evaluateEvVehicleDayChain(params: {
  vehicle: VehicleDto;
  date: string;
  rides: PlannedRideDto[];
  externalVehicleBusySlots?: ExternalVehicleBusySlot[];
  proposedRideIds?: Set<string>;
}): EvChargeViolation[] {
  const effectiveMax = getEffectiveEvMaxDriveMinutes(params.vehicle);
  if (effectiveMax <= 0) return [];
  const requiredChargeMin = Math.max(15, getEffectiveEvChargeDurationMinutes(params.vehicle));

  const segments: EvDriveSegment[] = [];
  for (const ride of params.rides) {
    if (!isRideActiveStatus(ride.status)) continue;
    if (ride.date !== params.date) continue;
    const usesVehicle =
      ride.vehicleId === params.vehicle.id ||
      ride.secondaryVehicleId === params.vehicle.id;
    if (!usesVehicle) continue;

    const startMin = timeToMinutes(ride.startTime);
    const endMin = timeToMinutes(ride.endTime);
    if (endMin <= startMin) continue;

    segments.push({
      id: ride.id,
      startMin,
      endMin,
      durationMin: endMin - startMin,
      isProposedAi:
        ride.source === 'ai' &&
        (!params.proposedRideIds || params.proposedRideIds.has(ride.id)),
      isColleagueSlot: false,
    });
  }

  const chargingWindows: Array<{ startMin: number; endMin: number }> = [];
  for (const slot of params.externalVehicleBusySlots ?? []) {
    if (slot.date !== params.date) continue;
    const usesVehicle =
      slot.vehicleId === params.vehicle.id ||
      slot.secondaryVehicleId === params.vehicle.id;
    if (!usesVehicle) continue;

    const startMin = timeToMinutes(slot.startTime);
    const endMin = timeToMinutes(slot.endTime);
    if (endMin <= startMin) continue;

    if (slot.blockId) {
      if (slot.blockType === 'charging') {
        chargingWindows.push({ startMin, endMin });
      }
      continue;
    }

    segments.push({
      id: slot.rideId,
      startMin,
      endMin,
      durationMin: endMin - startMin,
      isProposedAi: false,
      isColleagueSlot: true,
    });
  }

  if (segments.length === 0) return [];

  segments.sort((a, b) => a.startMin - b.startMin || a.endMin - b.endMin);

  const hasChargingGapBetween = (prevEndMin: number, nextStartMin: number): boolean => {
    const gap = nextStartMin - prevEndMin;
    if (gap >= requiredChargeMin) return true;
    return chargingWindows.some(
      (cw) => cw.endMin > prevEndMin && cw.startMin < nextStartMin && cw.endMin - cw.startMin >= 15,
    );
  };

  const violations: EvChargeViolation[] = [];
  let cumulativeMin = 0;
  let lastEndMin: number | null = null;

  for (const seg of segments) {
    if (lastEndMin !== null) {
      if (hasChargingGapBetween(lastEndMin, seg.startMin)) {
        cumulativeMin = 0;
      }
    }
    cumulativeMin += seg.durationMin;
    if (cumulativeMin > effectiveMax) {
      violations.push({
        rideId: seg.id,
        date: params.date,
        vehicleId: params.vehicle.id,
        vehicleCode: params.vehicle.code,
        cumulativeDriveMin: cumulativeMin,
        effectiveMaxDriveMinutes: effectiveMax,
        requiredChargeDurationMinutes: requiredChargeMin,
        isProposedAi: seg.isProposedAi,
        isColleagueSlot: seg.isColleagueSlot,
      });
    }
    lastEndMin = lastEndMin === null ? seg.endMin : Math.max(lastEndMin, seg.endMin);
  }

  return violations;
}
