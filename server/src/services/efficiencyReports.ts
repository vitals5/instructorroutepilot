import type pg from 'pg';
import { getPool } from '../db.js';
import type {
  DaySchedule,
  EfficiencyReportCapacityForecastDto,
  EfficiencyReportCategoryBreakdownDto,
  EfficiencyReportCategoryMetricDto,
  EfficiencyReportInstructorRowDto,
  EfficiencyReportResponseDto,
  EfficiencyReportSummaryDto,
  EfficiencyReportTimelineBucketDto,
  EfficiencyReportTrendsDto,
  EfficiencyReportVehicleRowDto,
  LessonStatus,
  LicenseClass,
  RideCategory,
  RideTransmissionType,
  SchoolFinancialSettingsDto,
  TransmissionType,
  UserRole,
  VehicleAvailabilityMode,
  VehicleAvailabilityRuleDto,
  VehicleBlockType,
  VehicleType,
  WeekdayKey,
} from '../types.js';
import {
  addDays,
  berlinLocalToUtcDate,
  formatDateDe,
  formatIsoDate,
  getIsoWeekKey,
  getIsoWeekNumber,
  getWeekday,
  isValidIsoDate,
  isValidTime,
  normalizePgTime,
  timeToMinutes,
  todayBerlinIso,
} from './dateUtils.js';
import { extractBerlinDateAndTime } from './examCountdown.js';
import {
  computeFinancialControlling,
  loadSchoolFinancialSettings,
} from './financialControlling.js';
import { normalizeRideCategory } from './rideCounters.js';
import { getRequiredSpecialUnits, isRideActiveStatus } from './trainingRules.js';
import {
  getEffectiveVehicleAllowedWindowsForDate,
  loadSchoolVehicleAvailabilityRules,
} from './vehicleAvailability.js';
import { loadDrivingSchool } from './workspace.js';

export interface EfficiencyReportRideInput {
  id: string;
  instructorId: string;
  instructorName?: string | null;
  studentId: string;
  branchId: string | null;
  vehicleId: string | null;
  secondaryVehicleId: string | null;
  category: RideCategory;
  transmission: RideTransmissionType;
  date: string;
  startTime?: string | null;
  source?: 'manual' | 'ai';
  studentLicenseClass?: LicenseClass | null;
  durationMin: number;
  estimatedDeadheadMin: number;
  estimatedDeadheadKm: number;
  status: LessonStatus;
  filledCancelledRideId: string | null;
}

export interface EfficiencyReportVehicleInput {
  id: string;
  code: string;
  label: string;
  vehicleType: VehicleType;
  transmission: TransmissionType;
  isElectric: boolean;
  isActive: boolean;
  defaultInstructorId: string | null;
  availabilityMode?: VehicleAvailabilityMode;
}

export interface EfficiencyReportBlockerInput {
  id: string;
  vehicleId: string;
  blockType: VehicleBlockType;
  startAt: Date | string;
  endAt: Date | string;
}

export interface EfficiencyReportWorkRuleInput {
  instructorId: string;
  activeDays: number[];
  daySchedules: Partial<Record<WeekdayKey, DaySchedule>> | null;
  startTime: string;
  endTime: string;
  b197ManualFromLesson: number;
  b197ManualLessonCount: number | null;
}

export interface EfficiencyReportInstructorInput {
  id: string;
  fullName: string;
  isActive: boolean;
}

export interface EfficiencyReportStudentInput {
  id: string;
  instructorId: string | null;
  licenseClass: LicenseClass;
  practicalExamDate: string | null;
  completedRegularUnits: number;
  completedOverlandUnits: number;
  completedHighwayUnits: number;
  completedNightUnits: number;
  completedSpecialUnits: number;
  completedManualRideUnits?: number;
  plannedUnitsByCategory?: Partial<Record<RideCategory, number>>;
  plannedManualUnits?: number;
}

export interface ComputeEfficiencyReportInput {
  schoolId: string;
  schoolName: string;
  generatedAt?: string;
  todayIso?: string;
  startDate?: string;
  endDate?: string;
  role: UserRole;
  canViewAllInstructors: boolean;
  canEditRevenueRate: boolean;
  restrictedToInstructorId: string | null;
  filterInstructorId: string | null;
  filterVehicleId: string | null;
  filterBranchId: string | null;
  filterLicenseClass?: LicenseClass | null;
  avgUnitRevenueEur: number | null;
  instructors: EfficiencyReportInstructorInput[];
  vehicles: EfficiencyReportVehicleInput[];
  workRules: EfficiencyReportWorkRuleInput[];
  rides: EfficiencyReportRideInput[];
  vehicleBlockers: EfficiencyReportBlockerInput[];
  students: EfficiencyReportStudentInput[];
  branches?: Array<{ id: string; name: string }>;
  vehicleAvailabilityRules?: VehicleAvailabilityRuleDto[];
  financialSettings?: SchoolFinancialSettingsDto | null;
}

const PRODUCTIVE_STATUSES = new Set<LessonStatus>(['completed', 'draft', 'confirmed', 'locked']);
const CANCELLED_STATUSES = new Set<LessonStatus>([
  'cancelled',
  'cancelled_by_student',
  'cancelled_by_school',
  'cancelled_billable',
  'cancelled_free',
  'no_show',
]);

const DEFAULT_DAILY_WORK_MIN = 8 * 60;

function round1(val: number): number {
  return Math.round(val * 10) / 10;
}

function round2(val: number): number {
  return Math.round(val * 100) / 100;
}

function toIsoDate(raw: Date | string | null | undefined): string {
  if (!raw) return '';
  if (raw instanceof Date) return formatIsoDate(raw);
  return String(raw).slice(0, 10);
}

function diffDaysInclusive(startIso: string, endIso: string): number {
  const [y1, m1, d1] = startIso.split('-').map(Number);
  const [y2, m2, d2] = endIso.split('-').map(Number);
  const t1 = Date.UTC(y1, m1 - 1, d1);
  const t2 = Date.UTC(y2, m2 - 1, d2);
  return Math.round((t2 - t1) / 86_400_000) + 1;
}

function enumerateDatesInclusive(startIso: string, endIso: string, maxDays = 370): string[] {
  const result: string[] = [];
  let cursor = startIso;
  let guard = 0;
  while (cursor <= endIso && guard < maxDays) {
    result.push(cursor);
    cursor = addDays(cursor, 1);
    guard += 1;
  }
  return result;
}

export function resolveReportDateRange(params: {
  startDate?: string;
  endDate?: string;
  todayIso?: string;
}): {
  ok: true;
  startDate: string;
  endDate: string;
  daysCount: number;
  previousStartDate: string;
  previousEndDate: string;
  todayIso: string;
} | { ok: false; error: string } {
  const todayIso =
    params.todayIso && isValidIsoDate(params.todayIso) ? params.todayIso : todayBerlinIso();
  const rawStart = params.startDate?.trim() || '';
  const rawEnd = params.endDate?.trim() || '';

  let startDate = rawStart;
  let endDate = rawEnd;

  if (!startDate && !endDate) {
    endDate = todayIso;
    startDate = addDays(todayIso, -27);
  } else if (startDate && !endDate) {
    endDate = addDays(startDate, 27);
  } else if (!startDate && endDate) {
    startDate = addDays(endDate, -27);
  }

  if (!isValidIsoDate(startDate) || !isValidIsoDate(endDate)) {
    return { ok: false, error: 'Ungültiges Datumsformat (erwartet YYYY-MM-DD).' };
  }
  if (startDate > endDate) {
    return { ok: false, error: 'Das Startdatum darf nicht nach dem Enddatum liegen.' };
  }

  const daysCount = diffDaysInclusive(startDate, endDate);
  if (daysCount > 366) {
    return { ok: false, error: 'Der maximal zulässige Auswertungszeitraum beträgt 366 Tage.' };
  }

  const previousEndDate = addDays(startDate, -1);
  const previousStartDate = addDays(previousEndDate, -(daysCount - 1));

  return {
    ok: true,
    startDate,
    endDate,
    daysCount,
    previousStartDate,
    previousEndDate,
    todayIso,
  };
}

function emptyCategoryMetric(): EfficiencyReportCategoryMetricDto {
  return {
    ridesCount: 0,
    durationMin: 0,
    units: 0,
    completedMin: 0,
    plannedMin: 0,
  };
}

function emptyCategoryBreakdown(): EfficiencyReportCategoryBreakdownDto {
  return {
    regular: emptyCategoryMetric(),
    overland: emptyCategoryMetric(),
    highway: emptyCategoryMetric(),
    night: emptyCategoryMetric(),
    specialClass: emptyCategoryMetric(),
    practicalExam: emptyCategoryMetric(),
  };
}

function addCategoryMetric(
  breakdown: EfficiencyReportCategoryBreakdownDto,
  category: RideCategory,
  durationMin: number,
  isCompleted: boolean,
): void {
  const target =
    category === 'overland'
      ? breakdown.overland
      : category === 'highway'
        ? breakdown.highway
        : category === 'night'
          ? breakdown.night
          : category === 'special_class'
            ? breakdown.specialClass
            : category === 'practical_exam'
              ? breakdown.practicalExam
              : breakdown.regular;

  target.ridesCount += 1;
  target.durationMin += durationMin;
  target.units = round2(target.durationMin / 45);
  if (isCompleted) {
    target.completedMin += durationMin;
  } else {
    target.plannedMin += durationMin;
  }
}

interface PeriodAggregate {
  totalProductiveRides: number;
  completedRides: number;
  plannedRides: number;
  productiveMin: number;
  completedMin: number;
  plannedMin: number;
  deadheadMin: number;
  deadheadKm: number;
  completedDeadheadMin: number;
  plannedDeadheadMin: number;
  efficiencyPercent: number | null;
  deadheadSharePercent: number | null;
  categoryBreakdown: EfficiencyReportCategoryBreakdownDto;
  cancelledByStudentCount: number;
  cancelledFreeCount: number;
  cancelledBillableCount: number;
  noShowCount: number;
  totalCancelledCount: number;
  totalCancelledMin: number;
  billableCancelledMin: number;
  rescuedRidesCount: number;
  rescuedMin: number;
}

function aggregateRides(rides: EfficiencyReportRideInput[]): PeriodAggregate {
  const categoryBreakdown = emptyCategoryBreakdown();
  let completedRides = 0;
  let plannedRides = 0;
  let completedMin = 0;
  let plannedMin = 0;
  let completedDeadheadMin = 0;
  let plannedDeadheadMin = 0;
  let deadheadKmRaw = 0;

  let cancelledByStudentCount = 0;
  let cancelledFreeCount = 0;
  let cancelledBillableCount = 0;
  let noShowCount = 0;
  let totalCancelledMin = 0;
  let billableCancelledMin = 0;

  let rescuedRidesCount = 0;
  let rescuedMin = 0;

  for (const r of rides) {
    const dur = Math.max(0, Math.round(r.durationMin || 0));
    const dhMin = Math.max(0, Math.round(r.estimatedDeadheadMin || 0));
    const dhKm = Math.max(0, Number(r.estimatedDeadheadKm || 0));

    if (PRODUCTIVE_STATUSES.has(r.status)) {
      const isComp = r.status === 'completed';
      if (isComp) {
        completedRides += 1;
        completedMin += dur;
        completedDeadheadMin += dhMin;
      } else {
        plannedRides += 1;
        plannedMin += dur;
        plannedDeadheadMin += dhMin;
      }
      deadheadKmRaw += dhKm;
      addCategoryMetric(categoryBreakdown, r.category, dur, isComp);

      if (r.filledCancelledRideId) {
        rescuedRidesCount += 1;
        rescuedMin += dur;
      }
    } else if (CANCELLED_STATUSES.has(r.status)) {
      totalCancelledMin += dur;
      if (r.status === 'cancelled_by_student') {
        cancelledByStudentCount += 1;
      } else if (r.status === 'cancelled' || r.status === 'cancelled_free') {
        cancelledFreeCount += 1;
      } else if (r.status === 'cancelled_billable') {
        cancelledBillableCount += 1;
        billableCancelledMin += dur;
      } else if (r.status === 'no_show') {
        noShowCount += 1;
      }
    }
  }

  const productiveMin = completedMin + plannedMin;
  const deadheadMin = completedDeadheadMin + plannedDeadheadMin;
  const totalRoadMin = productiveMin + deadheadMin;

  return {
    totalProductiveRides: completedRides + plannedRides,
    completedRides,
    plannedRides,
    productiveMin,
    completedMin,
    plannedMin,
    deadheadMin,
    deadheadKm: round1(deadheadKmRaw),
    completedDeadheadMin,
    plannedDeadheadMin,
    efficiencyPercent: totalRoadMin > 0 ? round1((productiveMin / totalRoadMin) * 100) : null,
    deadheadSharePercent: totalRoadMin > 0 ? round1((deadheadMin / totalRoadMin) * 100) : null,
    categoryBreakdown,
    cancelledByStudentCount,
    cancelledFreeCount,
    cancelledBillableCount,
    noShowCount,
    totalCancelledCount:
      cancelledByStudentCount + cancelledFreeCount + cancelledBillableCount + noShowCount,
    totalCancelledMin,
    billableCancelledMin,
    rescuedRidesCount,
    rescuedMin,
  };
}

function getWorkRuleDayMinutes(
  rule: EfficiencyReportWorkRuleInput | undefined,
  dateIso: string,
): number {
  if (!rule) {
    const wd = getWeekday(dateIso);
    return wd === 'sat' || wd === 'sun' ? 0 : DEFAULT_DAILY_WORK_MIN;
  }
  const wdKey = getWeekday(dateIso);
  const daySchedule = rule.daySchedules?.[wdKey];
  if (daySchedule) {
    if (!daySchedule.enabled) return 0;
    const s = isValidTime(normalizePgTime(daySchedule.start))
      ? timeToMinutes(daySchedule.start)
      : 8 * 60;
    const e = isValidTime(normalizePgTime(daySchedule.end))
      ? timeToMinutes(daySchedule.end)
      : 20 * 60;
    return Math.max(0, e - s);
  }
  const wdNum = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'].indexOf(wdKey) + 1;
  if (!rule.activeDays.includes(wdNum)) {
    return 0;
  }
  const s = isValidTime(normalizePgTime(rule.startTime)) ? timeToMinutes(rule.startTime) : 8 * 60;
  const e = isValidTime(normalizePgTime(rule.endTime)) ? timeToMinutes(rule.endTime) : 20 * 60;
  return Math.max(0, e - s);
}

function computeRuleRangeCapacityMin(
  rule: EfficiencyReportWorkRuleInput | undefined,
  dates: string[],
): number {
  let total = 0;
  for (const d of dates) {
    total += getWorkRuleDayMinutes(rule, d);
  }
  return total;
}

function computeBlockedMinutesInPeriod(
  blockers: EfficiencyReportBlockerInput[],
  startDate: string,
  endDate: string,
): Map<string, { workshopMin: number; chargingMin: number }> {
  const windowStart = berlinLocalToUtcDate(startDate, '00:00');
  const windowEnd = berlinLocalToUtcDate(addDays(endDate, 1), '00:00');
  const result = new Map<string, { workshopMin: number; chargingMin: number }>();

  if (!windowStart || !windowEnd) {
    return result;
  }
  const winStartMs = windowStart.getTime();
  const winEndMs = windowEnd.getTime();

  for (const b of blockers) {
    const sMs =
      b.startAt instanceof Date ? b.startAt.getTime() : new Date(String(b.startAt)).getTime();
    const eMs = b.endAt instanceof Date ? b.endAt.getTime() : new Date(String(b.endAt)).getTime();
    if (!Number.isFinite(sMs) || !Number.isFinite(eMs) || eMs <= sMs) continue;
    const overlapStart = Math.max(winStartMs, sMs);
    const overlapEnd = Math.min(winEndMs, eMs);
    if (overlapEnd <= overlapStart) continue;

    const mins = Math.round((overlapEnd - overlapStart) / 60_000);
    if (mins <= 0) continue;

    const entry = result.get(b.vehicleId) ?? { workshopMin: 0, chargingMin: 0 };
    if (b.blockType === 'charging') {
      entry.chargingMin += mins;
    } else {
      entry.workshopMin += mins;
    }
    result.set(b.vehicleId, entry);
  }
  return result;
}

function computeVehicleRowsForPeriod(params: {
  vehicles: EfficiencyReportVehicleInput[];
  rides: EfficiencyReportRideInput[];
  blockers: EfficiencyReportBlockerInput[];
  workRules: EfficiencyReportWorkRuleInput[];
  vehicleAvailabilityRules?: VehicleAvailabilityRuleDto[];
  scopeInstructorId?: string | null;
  startDate: string;
  endDate: string;
}): {
  rows: EfficiencyReportVehicleRowDto[];
  fleetUtilizationPercent: number | null;
  totalBlockedMin: number;
  workshopBlockedMin: number;
  chargingBlockedMin: number;
} {
  const dates = enumerateDatesInclusive(params.startDate, params.endDate);
  const ruleByInstructor = new Map(params.workRules.map((r) => [r.instructorId, r]));
  const avgSchoolCapacityMin =
    params.workRules.length > 0
      ? Math.round(
          params.workRules.reduce((acc, r) => acc + computeRuleRangeCapacityMin(r, dates), 0) /
            params.workRules.length,
        )
      : computeRuleRangeCapacityMin(undefined, dates);

  const blockerMap = computeBlockedMinutesInPeriod(
    params.blockers,
    params.startDate,
    params.endDate,
  );

  const statsByVehicle = new Map<
    string,
    { ridesCount: number; productiveMin: number; deadheadMin: number; deadheadKm: number }
  >();
  for (const r of params.rides) {
    if (!PRODUCTIVE_STATUSES.has(r.status)) continue;
    const vehIds = new Set<string>();
    if (r.vehicleId) vehIds.add(r.vehicleId);
    if (r.secondaryVehicleId) vehIds.add(r.secondaryVehicleId);
    for (const vid of vehIds) {
      const s = statsByVehicle.get(vid) ?? {
        ridesCount: 0,
        productiveMin: 0,
        deadheadMin: 0,
        deadheadKm: 0,
      };
      s.ridesCount += 1;
      s.productiveMin += Math.max(0, Math.round(r.durationMin || 0));
      s.deadheadMin += Math.max(0, Math.round(r.estimatedDeadheadMin || 0));
      s.deadheadKm += Math.max(0, Number(r.estimatedDeadheadKm || 0));
      statsByVehicle.set(vid, s);
    }
  }

  let sumRoadMin = 0;
  let sumAvailCapMin = 0;
  let totalBlockedMin = 0;
  let totalWorkshopBlockedMin = 0;
  let totalChargingBlockedMin = 0;

  const rows: EfficiencyReportVehicleRowDto[] = params.vehicles.map((v) => {
    const s = statsByVehicle.get(v.id) ?? {
      ridesCount: 0,
      productiveMin: 0,
      deadheadMin: 0,
      deadheadKm: 0,
    };
    const b = blockerMap.get(v.id) ?? { workshopMin: 0, chargingMin: 0 };
    const vehBlockedTotal = b.workshopMin + b.chargingMin;

    const assignedRule = v.defaultInstructorId
      ? ruleByInstructor.get(v.defaultInstructorId)
      : undefined;
    const rawCap = assignedRule
      ? computeRuleRangeCapacityMin(assignedRule, dates)
      : avgSchoolCapacityMin;
    let availableCapacityMin = Math.max(0, rawCap);

    if (
      v.availabilityMode === 'scheduled_windows' &&
      params.vehicleAvailabilityRules &&
      params.vehicleAvailabilityRules.some((r) => r.vehicleId === v.id)
    ) {
      const targetInstId = params.scopeInstructorId || v.defaultInstructorId || '__school__';
      let sharingTotal = 0;
      for (const dIso of dates) {
        const wins = getEffectiveVehicleAllowedWindowsForDate({
          vehicle: { id: v.id, availabilityMode: 'scheduled_windows' },
          rules: params.vehicleAvailabilityRules,
          instructorId: targetInstId,
          dateIso: dIso,
        });
        for (const w of wins) {
          sharingTotal += Math.max(0, w.endMin - w.startMin);
        }
      }
      if (sharingTotal > 0) {
        availableCapacityMin = sharingTotal;
      }
    }

    const roadMin = s.productiveMin + s.deadheadMin;
    const netAvailableMin = Math.max(0, availableCapacityMin - vehBlockedTotal);

    if (v.isActive || roadMin > 0 || vehBlockedTotal > 0) {
      sumRoadMin += roadMin;
      sumAvailCapMin += availableCapacityMin;
      totalBlockedMin += vehBlockedTotal;
      totalWorkshopBlockedMin += b.workshopMin;
      totalChargingBlockedMin += b.chargingMin;
    }

    return {
      vehicleId: v.id,
      code: v.code,
      label: v.label,
      vehicleType: v.vehicleType,
      transmission: v.transmission,
      isElectric: v.isElectric,
      isActive: v.isActive,
      ridesCount: s.ridesCount,
      productiveMin: s.productiveMin,
      productiveUnits: round2(s.productiveMin / 45),
      deadheadMin: s.deadheadMin,
      deadheadKm: round1(s.deadheadKm),
      workshopBlockedMin: b.workshopMin,
      chargingBlockedMin: b.chargingMin,
      totalBlockedMin: vehBlockedTotal,
      availableCapacityMin,
      utilizationPercent: availableCapacityMin > 0 ? round1((roadMin / availableCapacityMin) * 100) : 0,
      effectiveUtilizationPercent:
        netAvailableMin > 0 ? round1((roadMin / netAvailableMin) * 100) : 0,
    };
  });

  rows.sort((a, b) => b.utilizationPercent - a.utilizationPercent || b.productiveMin - a.productiveMin);

  return {
    rows,
    fleetUtilizationPercent: sumAvailCapMin > 0 ? round1((sumRoadMin / sumAvailCapMin) * 100) : null,
    totalBlockedMin,
    workshopBlockedMin: totalWorkshopBlockedMin,
    chargingBlockedMin: totalChargingBlockedMin,
  };
}

function buildTimelineSeries(
  rides: EfficiencyReportRideInput[],
  startDate: string,
  endDate: string,
  daysCount: number,
): { granularity: 'day' | 'week'; buckets: EfficiencyReportTimelineBucketDto[] } {
  const granularity: 'day' | 'week' = daysCount <= 14 ? 'day' : 'week';
  const dates = enumerateDatesInclusive(startDate, endDate);
  const bucketMap = new Map<
    string,
    {
      label: string;
      startDate: string;
      endDate: string;
      rides: EfficiencyReportRideInput[];
    }
  >();

  const shortWd = ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'];

  for (const d of dates) {
    if (granularity === 'day') {
      const [y, m, day] = d.split('-').map(Number);
      const wd = shortWd[new Date(y, m - 1, day, 12, 0, 0).getDay()];
      bucketMap.set(d, {
        label: `${wd} ${formatDateDe(d).slice(0, 5)}`,
        startDate: d,
        endDate: d,
        rides: [],
      });
    } else {
      const wkKey = getIsoWeekKey(d);
      const existing = bucketMap.get(wkKey);
      if (!existing) {
        bucketMap.set(wkKey, {
          label: `KW ${String(getIsoWeekNumber(d)).padStart(2, '0')}`,
          startDate: d,
          endDate: d,
          rides: [],
        });
      } else {
        existing.endDate = d;
      }
    }
  }

  for (const r of rides) {
    const key = granularity === 'day' ? r.date : getIsoWeekKey(r.date);
    const bucket = bucketMap.get(key);
    if (bucket) {
      bucket.rides.push(r);
    }
  }

  const buckets: EfficiencyReportTimelineBucketDto[] = Array.from(bucketMap.entries()).map(
    ([bucketKey, entry]) => {
      const agg = aggregateRides(entry.rides);
      return {
        bucketKey,
        label: entry.label,
        startDate: entry.startDate,
        endDate: entry.endDate,
        productiveMin: agg.productiveMin,
        completedMin: agg.completedMin,
        plannedMin: agg.plannedMin,
        deadheadMin: agg.deadheadMin,
        efficiencyPercent: agg.efficiencyPercent,
        cancelledCount: agg.totalCancelledCount,
        rescuedCount: agg.rescuedRidesCount,
      };
    },
  );

  return { granularity, buckets };
}

function buildInstructorRows(params: {
  instructors: EfficiencyReportInstructorInput[];
  rides: EfficiencyReportRideInput[];
  avgUnitRevenueEur: number | null;
}): EfficiencyReportInstructorRowDto[] {
  const ridesByInstructor = new Map<string, EfficiencyReportRideInput[]>();
  const nameFallbackById = new Map<string, string>();

  for (const r of params.rides) {
    const arr = ridesByInstructor.get(r.instructorId) ?? [];
    arr.push(r);
    ridesByInstructor.set(r.instructorId, arr);
    if (r.instructorName?.trim()) {
      nameFallbackById.set(r.instructorId, r.instructorName.trim());
    }
  }

  const mapById = new Map<string, EfficiencyReportInstructorInput>(
    params.instructors.map((i) => [i.id, i]),
  );
  for (const [id, fallbackName] of nameFallbackById.entries()) {
    if (!mapById.has(id)) {
      mapById.set(id, { id, fullName: fallbackName, isActive: false });
    }
  }

  const rows: EfficiencyReportInstructorRowDto[] = Array.from(mapById.values()).map((inst) => {
    const agg = aggregateRides(ridesByInstructor.get(inst.id) ?? []);
    const productiveUnits = round2(agg.productiveMin / 45);
    const rescuedUnits = round2(agg.rescuedMin / 45);
    const rate =
      params.avgUnitRevenueEur !== null && params.avgUnitRevenueEur > 0
        ? params.avgUnitRevenueEur
        : null;

    return {
      instructorId: inst.id,
      instructorName: inst.fullName,
      isActive: inst.isActive,
      ridesCount: agg.totalProductiveRides,
      completedRides: agg.completedRides,
      plannedRides: agg.plannedRides,
      productiveMin: agg.productiveMin,
      productiveUnits,
      completedMin: agg.completedMin,
      plannedMin: agg.plannedMin,
      deadheadMin: agg.deadheadMin,
      deadheadKm: agg.deadheadKm,
      efficiencyPercent: agg.efficiencyPercent,
      deadheadSharePercent: agg.deadheadSharePercent,
      cancelledCount: agg.totalCancelledCount,
      rescuedCount: agg.rescuedRidesCount,
      rescuedUnits,
      estimatedRevenueEur: rate !== null ? round2(productiveUnits * rate) : null,
      estimatedRescuedRevenueEur: rate !== null ? round2(rescuedUnits * rate) : null,
    };
  });

  rows.sort((a, b) => b.productiveMin - a.productiveMin || a.instructorName.localeCompare(b.instructorName));
  return rows;
}

function buildCapacityForecast8Weeks(params: {
  students: EfficiencyReportStudentInput[];
  workRules: EfficiencyReportWorkRuleInput[];
  todayIso: string;
}): EfficiencyReportCapacityForecastDto {
  const horizonDays = 56;
  const horizonStart = params.todayIso;
  const horizonEnd = addDays(horizonStart, horizonDays);
  const ruleByInstructor = new Map(params.workRules.map((r) => [r.instructorId, r]));

  let totalOpenOverlandUnits = 0;
  let totalOpenHighwayUnits = 0;
  let totalOpenNightUnits = 0;
  let totalOpenSpecialClassUnits = 0;
  let unscheduledSpecialUnits = 0;

  let b197StudentsNeedingManualCount = 0;
  let totalOpenB197ManualUnits = 0;
  let unscheduledB197ManualUnits = 0;

  let urgentExamStudentsCount = 0;
  let urgentOpenSpecialUnits = 0;
  let urgentOpenB197ManualUnits = 0;

  for (const st of params.students) {
    const req = getRequiredSpecialUnits(st.licenseClass);
    const openOverland = Math.max(0, req.overland - st.completedOverlandUnits);
    const openHighway = Math.max(0, req.highway - st.completedHighwayUnits);
    const openNight = Math.max(0, req.night - st.completedNightUnits);
    const openSpecialClass = Math.max(0, req.specialClass - st.completedSpecialUnits);

    const plannedMap = st.plannedUnitsByCategory ?? {};
    const unschedStudentSpecial =
      Math.max(0, openOverland - (plannedMap.overland ?? 0)) +
      Math.max(0, openHighway - (plannedMap.highway ?? 0)) +
      Math.max(0, openNight - (plannedMap.night ?? 0)) +
      Math.max(0, openSpecialClass - (plannedMap.special_class ?? 0));

    totalOpenOverlandUnits += openOverland;
    totalOpenHighwayUnits += openHighway;
    totalOpenNightUnits += openNight;
    totalOpenSpecialClassUnits += openSpecialClass;
    unscheduledSpecialUnits += unschedStudentSpecial;

    const studentOpenSpecialTotal = openOverland + openHighway + openNight + openSpecialClass;

    let studentOpenB197Manual = 0;
    if (st.licenseClass === 'B197') {
      const rule = st.instructorId ? ruleByInstructor.get(st.instructorId) : undefined;
      const requiredManual = rule?.b197ManualLessonCount ?? 10;
      const switchAt = rule?.b197ManualFromLesson ?? 5;
      const impliedCompletedManual = Math.max(0, st.completedRegularUnits - (switchAt - 1));
      const completedManual = Math.max(
        st.completedManualRideUnits ?? 0,
        impliedCompletedManual,
      );
      studentOpenB197Manual = Math.max(0, requiredManual - completedManual);
      if (studentOpenB197Manual > 0) {
        b197StudentsNeedingManualCount += 1;
        totalOpenB197ManualUnits += studentOpenB197Manual;
        unscheduledB197ManualUnits += Math.max(
          0,
          studentOpenB197Manual - (st.plannedManualUnits ?? 0),
        );
      }
    }

    if (
      st.practicalExamDate &&
      st.practicalExamDate >= horizonStart &&
      st.practicalExamDate <= horizonEnd
    ) {
      urgentExamStudentsCount += 1;
      urgentOpenSpecialUnits += studentOpenSpecialTotal;
      urgentOpenB197ManualUnits += studentOpenB197Manual;
    }
  }

  return {
    horizonDays,
    horizonStart,
    horizonEnd,
    activeStudentsCount: params.students.length,
    totalOpenOverlandUnits,
    totalOpenHighwayUnits,
    totalOpenNightUnits,
    totalOpenSpecialClassUnits,
    totalOpenSpecialUnits:
      totalOpenOverlandUnits +
      totalOpenHighwayUnits +
      totalOpenNightUnits +
      totalOpenSpecialClassUnits,
    unscheduledSpecialUnits,
    b197StudentsNeedingManualCount,
    totalOpenB197ManualUnits,
    unscheduledB197ManualUnits,
    urgentExamStudentsCount,
    urgentOpenSpecialUnits,
    urgentOpenB197ManualUnits,
  };
}

function pctDelta(current: number, previous: number): number | null {
  if (previous <= 0) {
    return null;
  }
  return round1(((current - previous) / previous) * 100);
}

/**
 * Pure computation of the full Efficiency, Deadhead & Fleet Utilization Report from preloaded data.
 */
export function computeEfficiencyReportFromData(
  input: ComputeEfficiencyReportInput,
): EfficiencyReportResponseDto {
  const resolvedRange = resolveReportDateRange({
    startDate: input.startDate,
    endDate: input.endDate,
    todayIso: input.todayIso,
  });
  if (!resolvedRange.ok) {
    throw new Error(resolvedRange.error);
  }

  const { startDate, endDate, daysCount, previousStartDate, previousEndDate, todayIso } =
    resolvedRange;

  const isRestrictedInstructor = Boolean(input.restrictedToInstructorId);
  const scopeInstructorId = isRestrictedInstructor
    ? input.restrictedToInstructorId
    : input.filterInstructorId;

  const matchesScopeRide = (r: EfficiencyReportRideInput): boolean => {
    if (scopeInstructorId && r.instructorId !== scopeInstructorId) return false;
    if (input.filterBranchId && r.branchId !== input.filterBranchId) return false;
    if (input.filterLicenseClass && r.studentLicenseClass !== input.filterLicenseClass) {
      return false;
    }
    if (
      input.filterVehicleId &&
      r.vehicleId !== input.filterVehicleId &&
      r.secondaryVehicleId !== input.filterVehicleId
    ) {
      return false;
    }
    return true;
  };

  // For instructors, vehicle utilization remains school-wide workload (no colleague attribution or revenue),
  // whereas for school_admin/dispatcher filtering by an instructor filters the vehicle breakdown as well.
  const matchesVehicleScopeRide = (r: EfficiencyReportRideInput): boolean => {
    if (!isRestrictedInstructor && input.filterInstructorId && r.instructorId !== input.filterInstructorId) {
      return false;
    }
    if (input.filterBranchId && r.branchId !== input.filterBranchId) return false;
    if (input.filterLicenseClass && r.studentLicenseClass !== input.filterLicenseClass) {
      return false;
    }
    if (
      input.filterVehicleId &&
      r.vehicleId !== input.filterVehicleId &&
      r.secondaryVehicleId !== input.filterVehicleId
    ) {
      return false;
    }
    return true;
  };

  const currentRides = input.rides.filter(
    (r) => r.date >= startDate && r.date <= endDate && matchesScopeRide(r),
  );
  const previousRides = input.rides.filter(
    (r) => r.date >= previousStartDate && r.date <= previousEndDate && matchesScopeRide(r),
  );

  const currentVehicleRides = input.rides.filter(
    (r) => r.date >= startDate && r.date <= endDate && matchesVehicleScopeRide(r),
  );
  const previousVehicleRides = input.rides.filter(
    (r) => r.date >= previousStartDate && r.date <= previousEndDate && matchesVehicleScopeRide(r),
  );

  const scopedVehicles = input.filterVehicleId
    ? input.vehicles.filter((v) => v.id === input.filterVehicleId)
    : input.vehicles;
  const scopedBlockers = input.filterVehicleId
    ? input.vehicleBlockers.filter((b) => b.vehicleId === input.filterVehicleId)
    : input.vehicleBlockers;

  const curAgg = aggregateRides(currentRides);
  const prevAgg = aggregateRides(previousRides);

  const curFleet = computeVehicleRowsForPeriod({
    vehicles: scopedVehicles,
    rides: currentVehicleRides,
    blockers: scopedBlockers,
    workRules: input.workRules,
    vehicleAvailabilityRules: input.vehicleAvailabilityRules,
    scopeInstructorId,
    startDate,
    endDate,
  });
  const prevFleet = computeVehicleRowsForPeriod({
    vehicles: scopedVehicles,
    rides: previousVehicleRides,
    blockers: scopedBlockers,
    workRules: input.workRules,
    vehicleAvailabilityRules: input.vehicleAvailabilityRules,
    scopeInstructorId,
    startDate: previousStartDate,
    endDate: previousEndDate,
  });

  const productiveUnits = round2(curAgg.productiveMin / 45);
  const completedUnits = round2(curAgg.completedMin / 45);
  const plannedUnits = round2(curAgg.plannedMin / 45);
  const rescuedUnits = round2(curAgg.rescuedMin / 45);
  const previousProductiveUnits = round2(prevAgg.productiveMin / 45);

  const rate =
    input.avgUnitRevenueEur !== null &&
    Number.isFinite(input.avgUnitRevenueEur) &&
    input.avgUnitRevenueEur > 0
      ? round2(input.avgUnitRevenueEur)
      : null;

  const savedDeadheadMin = Math.max(0, prevAgg.deadheadMin - curAgg.deadheadMin);
  const roi =
    rate !== null
      ? {
          avgUnitRevenueEur: rate,
          estimatedProductiveRevenueEur: round2(productiveUnits * rate),
          estimatedCompletedRevenueEur: round2(completedUnits * rate),
          estimatedPlannedRevenueEur: round2(plannedUnits * rate),
          estimatedRescuedRevenueEur: round2(rescuedUnits * rate),
          estimatedDeadheadCostEquivalentEur: round2((curAgg.deadheadMin / 45) * rate),
          estimatedSavedDeadheadEur: round2((savedDeadheadMin / 45) * rate),
        }
      : null;

  const summary: EfficiencyReportSummaryDto = {
    totalProductiveRides: curAgg.totalProductiveRides,
    completedRides: curAgg.completedRides,
    plannedRides: curAgg.plannedRides,
    hasMixedActualAndPlanned: curAgg.completedRides > 0 && curAgg.plannedRides > 0,
    productiveMin: curAgg.productiveMin,
    productiveUnits,
    completedMin: curAgg.completedMin,
    completedUnits,
    plannedMin: curAgg.plannedMin,
    plannedUnits,
    deadheadMin: curAgg.deadheadMin,
    deadheadKm: curAgg.deadheadKm,
    completedDeadheadMin: curAgg.completedDeadheadMin,
    plannedDeadheadMin: curAgg.plannedDeadheadMin,
    totalRoadMin: curAgg.productiveMin + curAgg.deadheadMin,
    efficiencyPercent: curAgg.efficiencyPercent,
    deadheadSharePercent: curAgg.deadheadSharePercent,
    fleetUtilizationPercent: curFleet.fleetUtilizationPercent,
    totalBlockedMin: curFleet.totalBlockedMin,
    workshopBlockedMin: curFleet.workshopBlockedMin,
    chargingBlockedMin: curFleet.chargingBlockedMin,
    categoryBreakdown: curAgg.categoryBreakdown,
    cancellations: {
      totalCancelledCount: curAgg.totalCancelledCount,
      cancelledByStudentCount: curAgg.cancelledByStudentCount,
      cancelledFreeCount: curAgg.cancelledFreeCount,
      cancelledBillableCount: curAgg.cancelledBillableCount,
      noShowCount: curAgg.noShowCount,
      totalCancelledMin: curAgg.totalCancelledMin,
      totalCancelledUnits: round2(curAgg.totalCancelledMin / 45),
      billableCancelledUnits: round2(curAgg.billableCancelledMin / 45),
      rescuedRidesCount: curAgg.rescuedRidesCount,
      rescuedMin: curAgg.rescuedMin,
      rescuedUnits,
      rescueRatePercent:
        curAgg.totalCancelledCount > 0
          ? round1(Math.min(100, (curAgg.rescuedRidesCount / curAgg.totalCancelledCount) * 100))
          : null,
    },
    roi,
  };

  const trends: EfficiencyReportTrendsDto = {
    previousStartDate,
    previousEndDate,
    previousProductiveMin: prevAgg.productiveMin,
    previousProductiveUnits,
    previousDeadheadMin: prevAgg.deadheadMin,
    previousDeadheadKm: prevAgg.deadheadKm,
    previousEfficiencyPercent: prevAgg.efficiencyPercent,
    previousDeadheadSharePercent: prevAgg.deadheadSharePercent,
    previousFleetUtilizationPercent: prevFleet.fleetUtilizationPercent,
    previousCancelledCount: prevAgg.totalCancelledCount,
    previousRescuedRidesCount: prevAgg.rescuedRidesCount,
    productiveMinDeltaPct: pctDelta(curAgg.productiveMin, prevAgg.productiveMin),
    deadheadMinDeltaPct: pctDelta(curAgg.deadheadMin, prevAgg.deadheadMin),
    efficiencyDeltaPp:
      curAgg.efficiencyPercent !== null && prevAgg.efficiencyPercent !== null
        ? round1(curAgg.efficiencyPercent - prevAgg.efficiencyPercent)
        : null,
    deadheadShareDeltaPp:
      curAgg.deadheadSharePercent !== null && prevAgg.deadheadSharePercent !== null
        ? round1(curAgg.deadheadSharePercent - prevAgg.deadheadSharePercent)
        : null,
    fleetUtilizationDeltaPp:
      curFleet.fleetUtilizationPercent !== null && prevFleet.fleetUtilizationPercent !== null
        ? round1(curFleet.fleetUtilizationPercent - prevFleet.fleetUtilizationPercent)
        : null,
    cancelledRidesDelta: curAgg.totalCancelledCount - prevAgg.totalCancelledCount,
    rescuedRidesDelta: curAgg.rescuedRidesCount - prevAgg.rescuedRidesCount,
  };

  const timeline = buildTimelineSeries(currentRides, startDate, endDate, daysCount);

  const scopedInstructors = scopeInstructorId
    ? input.instructors.filter((i) => i.id === scopeInstructorId)
    : input.instructors;
  const instructors = buildInstructorRows({
    instructors: scopedInstructors,
    rides: currentRides,
    avgUnitRevenueEur: input.avgUnitRevenueEur,
  });

  const scopedStudents = (
    scopeInstructorId
      ? input.students.filter((s) => s.instructorId === scopeInstructorId)
      : input.students
  ).filter((s) => !input.filterLicenseClass || s.licenseClass === input.filterLicenseClass);
  const capacityForecast8Weeks = buildCapacityForecast8Weeks({
    students: scopedStudents,
    workRules: input.workRules,
    todayIso,
  });

  const financialControlling =
    input.role === 'school_admin' && !isRestrictedInstructor
      ? computeFinancialControlling({
          daysCount,
          avgUnitRevenueEur: rate,
          settings: input.financialSettings ?? null,
          rides: currentRides,
          instructors: scopedInstructors,
          vehicles: scopedVehicles,
          fleetRows: curFleet.rows,
          branches: input.branches,
          timelineGranularity: timeline.granularity,
          timelineBuckets: timeline.buckets,
        })
      : null;

  return {
    schoolId: input.schoolId,
    schoolName: input.schoolName,
    generatedAt: input.generatedAt ?? new Date().toISOString(),
    filters: {
      startDate,
      endDate,
      daysCount,
      instructorId: scopeInstructorId,
      vehicleId: input.filterVehicleId,
      branchId: input.filterBranchId,
      licenseClass: input.filterLicenseClass ?? null,
    },
    roleScope: {
      role: input.role,
      canViewAllInstructors: input.canViewAllInstructors,
      canEditRevenueRate: input.canEditRevenueRate,
      restrictedToInstructorId: input.restrictedToInstructorId,
    },
    avgUnitRevenueEur: rate,
    summary,
    trends,
    timelineGranularity: timeline.granularity,
    timeline: timeline.buckets,
    instructors,
    vehicles: curFleet.rows,
    capacityForecast8Weeks,
    financialControlling,
  };
}

/**
 * Loads school rides, vehicles, blockers, work rules, and active students from PostgreSQL
 * and builds the efficiency & deadhead report.
 */
export async function loadEfficiencyReportFromDb(
  params: {
    schoolId: string;
    role: UserRole;
    canViewAllInstructors: boolean;
    canEditRevenueRate: boolean;
    restrictedToInstructorId: string | null;
    startDate: string;
    endDate: string;
    previousStartDate: string;
    previousEndDate: string;
    todayIso: string;
    filterInstructorId: string | null;
    filterVehicleId: string | null;
    filterBranchId: string | null;
    filterLicenseClass?: LicenseClass | null;
  },
  db: pg.Pool | pg.PoolClient = getPool(),
): Promise<EfficiencyReportResponseDto> {
  const windowStartUtc = berlinLocalToUtcDate(params.previousStartDate, '00:00');
  const windowEndUtc = berlinLocalToUtcDate(addDays(params.endDate, 1), '00:00');

  const [
    schoolDto,
    instructorsRes,
    vehiclesRes,
    workRulesRes,
    ridesRes,
    studentsRes,
    studentRidesRes,
    blockersRes,
    branchesRes,
    availabilityRules,
    financialSettings,
  ] = await Promise.all([
      loadDrivingSchool(params.schoolId, db),
      db.query<{ id: string; full_name: string; is_active: boolean }>(
        `SELECT id, full_name, is_active
           FROM users
          WHERE school_id = $1
            AND role IN ('school_admin', 'instructor')
          ORDER BY full_name ASC`,
        [params.schoolId],
      ),
      db.query<{
        id: string;
        code: string;
        label: string;
        vehicle_type: VehicleType | null;
        transmission: TransmissionType;
        is_electric: boolean | null;
        is_active: boolean;
        default_instructor_id: string | null;
        availability_mode?: VehicleAvailabilityMode | null;
      }>(
        `SELECT id, code, label, vehicle_type, transmission,
                COALESCE(is_electric, FALSE) AS is_electric,
                is_active, default_instructor_id,
                COALESCE(availability_mode, 'unrestricted') AS availability_mode
           FROM vehicles
          WHERE school_id = $1
          ORDER BY is_active DESC, code ASC`,
        [params.schoolId],
      ),
      db.query<{
        instructor_id: string;
        active_days: number[] | null;
        day_schedules: Partial<Record<WeekdayKey, DaySchedule>> | null;
        start_time: string;
        end_time: string;
        b197_manual_from_lesson: number;
        b197_manual_lesson_count: number | null;
      }>(
        `SELECT wr.instructor_id, wr.active_days, wr.day_schedules,
                wr.start_time, wr.end_time,
                wr.b197_manual_from_lesson, wr.b197_manual_lesson_count
           FROM work_rules wr
           JOIN users u ON u.id = wr.instructor_id
          WHERE u.school_id = $1`,
        [params.schoolId],
      ),
      db.query<{
        id: string;
        instructor_id: string;
        instructor_name: string | null;
        student_id: string;
        branch_id: string | null;
        vehicle_id: string | null;
        secondary_vehicle_id: string | null;
        category: string | null;
        transmission: RideTransmissionType | null;
        lesson_date: Date | string;
        start_time?: string | null;
        source?: 'manual' | 'ai' | null;
        student_license_class?: LicenseClass | null;
        duration_min: number;
        estimated_deadhead_min: number | null;
        estimated_deadhead_km: number | null;
        status: LessonStatus;
        filled_cancelled_ride_id: string | null;
      }>(
        `SELECT pr.id,
                pr.instructor_id,
                inst.full_name AS instructor_name,
                pr.student_id,
                COALESCE(pr.branch_id, stu.default_branch_id) AS branch_id,
                pr.vehicle_id,
                pr.secondary_vehicle_id,
                pr.category,
                pr.transmission,
                pr.lesson_date,
                pr.start_time,
                pr.source,
                stu.license_class AS student_license_class,
                pr.duration_min,
                COALESCE(pr.estimated_deadhead_min, 0) AS estimated_deadhead_min,
                COALESCE(pr.estimated_deadhead_km, 0) AS estimated_deadhead_km,
                pr.status,
                pr.filled_cancelled_ride_id
           FROM planned_rides pr
           LEFT JOIN users inst ON inst.id = pr.instructor_id
           LEFT JOIN users stu ON stu.id = pr.student_id
          WHERE (pr.school_id = $1 OR (pr.school_id IS NULL AND inst.school_id = $1))
            AND pr.lesson_date >= $2::date
            AND pr.lesson_date <= $3::date`,
        [params.schoolId, params.previousStartDate, params.endDate],
      ),
      db.query<{
        id: string;
        instructor_id: string | null;
        license_class: LicenseClass | null;
        practical_exam_date: Date | string | null;
        completed_regular_units: number;
        completed_overland_units: number;
        completed_highway_units: number;
        completed_night_units: number;
        completed_special_units: number;
      }>(
        `SELECT id,
                instructor_id,
                license_class,
                practical_exam_date,
                COALESCE(completed_regular_units, 0) AS completed_regular_units,
                COALESCE(completed_overland_units, 0) AS completed_overland_units,
                COALESCE(completed_highway_units, 0) AS completed_highway_units,
                COALESCE(completed_night_units, 0) AS completed_night_units,
                COALESCE(completed_special_units, 0) AS completed_special_units
           FROM users
          WHERE school_id = $1
            AND role = 'student'
            AND is_active = TRUE
            AND student_status = 'active'
            AND ($2::uuid IS NULL OR default_branch_id = $2::uuid)`,
        [params.schoolId, params.filterBranchId],
      ),
      db.query<{
        student_id: string;
        status: LessonStatus;
        category: string | null;
        transmission: RideTransmissionType | null;
        duration_min: number;
        units_count: number | null;
        lesson_date: Date | string;
      }>(
        `SELECT pr.student_id,
                pr.status,
                pr.category,
                pr.transmission,
                pr.duration_min,
                COALESCE(pr.counted_units, GREATEST(1, ROUND(pr.duration_min / 45.0)))::int AS units_count,
                pr.lesson_date
           FROM planned_rides pr
           JOIN users stu ON stu.id = pr.student_id
          WHERE stu.school_id = $1
            AND stu.role = 'student'
            AND stu.is_active = TRUE
            AND stu.student_status = 'active'
            AND (
              pr.status = 'completed'
              OR (pr.status IN ('draft', 'confirmed', 'locked') AND pr.lesson_date >= $2::date)
            )`,
        [params.schoolId, params.todayIso],
      ),
      windowStartUtc && windowEndUtc
        ? db.query<{
            id: string;
            vehicle_id: string;
            block_type: VehicleBlockType;
            start_at: Date | string;
            end_at: Date | string;
          }>(
            `SELECT id, vehicle_id, block_type, start_at, end_at
               FROM vehicle_blocked_periods
              WHERE school_id = $1
                AND end_at > $2
                AND start_at < $3`,
            [params.schoolId, windowStartUtc, windowEndUtc],
          )
        : Promise.resolve({ rows: [] }),
      db
        .query<{ id: string; name: string }>(
          `SELECT id, name FROM branches WHERE school_id = $1`,
          [params.schoolId],
        )
        .catch(() => ({ rows: [] as Array<{ id: string; name: string }> })),
      loadSchoolVehicleAvailabilityRules(params.schoolId, { db }).catch(
        () => [] as VehicleAvailabilityRuleDto[],
      ),
      params.role === 'school_admin'
        ? loadSchoolFinancialSettings(params.schoolId, db).catch(() => null)
        : Promise.resolve(null),
    ]);

  const studentCompletedManualMap = new Map<string, number>();
  const studentPlannedCatMap = new Map<string, Partial<Record<RideCategory, number>>>();
  const studentPlannedManualMap = new Map<string, number>();

  for (const sr of studentRidesRes.rows) {
    const units = Math.max(
      1,
      Math.round(sr.units_count ?? Math.max(1, Math.round((sr.duration_min || 45) / 45))),
    );
    const cat = normalizeRideCategory(sr.category);
    if (sr.status === 'completed') {
      if (sr.transmission === 'manual' && cat === 'regular') {
        studentCompletedManualMap.set(
          sr.student_id,
          (studentCompletedManualMap.get(sr.student_id) ?? 0) + units,
        );
      }
    } else if (isRideActiveStatus(sr.status)) {
      const catMap = studentPlannedCatMap.get(sr.student_id) ?? {};
      catMap[cat] = (catMap[cat] ?? 0) + units;
      studentPlannedCatMap.set(sr.student_id, catMap);
      if (sr.transmission === 'manual' && cat === 'regular') {
        studentPlannedManualMap.set(
          sr.student_id,
          (studentPlannedManualMap.get(sr.student_id) ?? 0) + units,
        );
      }
    }
  }

  return computeEfficiencyReportFromData({
    schoolId: params.schoolId,
    schoolName: schoolDto?.name ?? 'Fahrschule',
    todayIso: params.todayIso,
    startDate: params.startDate,
    endDate: params.endDate,
    role: params.role,
    canViewAllInstructors: params.canViewAllInstructors,
    canEditRevenueRate: params.canEditRevenueRate,
    restrictedToInstructorId: params.restrictedToInstructorId,
    filterInstructorId: params.filterInstructorId,
    filterVehicleId: params.filterVehicleId,
    filterBranchId: params.filterBranchId,
    filterLicenseClass: params.filterLicenseClass ?? null,
    avgUnitRevenueEur: schoolDto?.avgUnitRevenueEur ?? null,
    instructors: instructorsRes.rows.map((r) => ({
      id: r.id,
      fullName: r.full_name,
      isActive: Boolean(r.is_active),
    })),
    vehicles: vehiclesRes.rows.map((v) => ({
      id: v.id,
      code: v.code,
      label: v.label,
      vehicleType:
        v.vehicle_type ?? (v.transmission === 'automatic' ? 'car_automatic' : 'car_manual'),
      transmission: v.transmission,
      isElectric: Boolean(v.is_electric),
      isActive: Boolean(v.is_active),
      defaultInstructorId: v.default_instructor_id ?? null,
      availabilityMode: v.availability_mode ?? undefined,
    })),
    workRules: workRulesRes.rows.map((w) => ({
      instructorId: w.instructor_id,
      activeDays: Array.isArray(w.active_days) ? w.active_days : [1, 2, 3, 4, 5],
      daySchedules: w.day_schedules ?? null,
      startTime: normalizePgTime(w.start_time || '08:00'),
      endTime: normalizePgTime(w.end_time || '20:00'),
      b197ManualFromLesson: w.b197_manual_from_lesson ?? 5,
      b197ManualLessonCount: w.b197_manual_lesson_count ?? 10,
    })),
    rides: ridesRes.rows.map((r) => ({
      id: r.id,
      instructorId: r.instructor_id,
      instructorName: r.instructor_name,
      studentId: r.student_id,
      branchId: r.branch_id ?? null,
      vehicleId: r.vehicle_id ?? null,
      secondaryVehicleId: r.secondary_vehicle_id ?? null,
      category: normalizeRideCategory(r.category),
      transmission: r.transmission ?? 'manual',
      date: toIsoDate(r.lesson_date),
      startTime: r.start_time ? normalizePgTime(String(r.start_time)) : null,
      source: r.source ?? 'manual',
      studentLicenseClass: r.student_license_class ?? null,
      durationMin: Number(r.duration_min || 0),
      estimatedDeadheadMin: Number(r.estimated_deadhead_min || 0),
      estimatedDeadheadKm: Number(r.estimated_deadhead_km || 0),
      status: r.status,
      filledCancelledRideId: r.filled_cancelled_ride_id ?? null,
    })),
    branches: branchesRes.rows.map((b) => ({ id: String(b.id), name: String(b.name) })),
    vehicleAvailabilityRules: availabilityRules,
    financialSettings,
    vehicleBlockers: blockersRes.rows.map((b) => ({
      id: b.id,
      vehicleId: b.vehicle_id,
      blockType: b.block_type,
      startAt: b.start_at,
      endAt: b.end_at,
    })),
    students: studentsRes.rows.map((st) => ({
      id: st.id,
      instructorId: st.instructor_id,
      licenseClass: st.license_class ?? 'B',
      practicalExamDate: extractBerlinDateAndTime(st.practical_exam_date, false).examDateIso,
      completedRegularUnits: Number(st.completed_regular_units || 0),
      completedOverlandUnits: Number(st.completed_overland_units || 0),
      completedHighwayUnits: Number(st.completed_highway_units || 0),
      completedNightUnits: Number(st.completed_night_units || 0),
      completedSpecialUnits: Number(st.completed_special_units || 0),
      completedManualRideUnits: studentCompletedManualMap.get(st.id) ?? 0,
      plannedUnitsByCategory: studentPlannedCatMap.get(st.id) ?? {},
      plannedManualUnits: studentPlannedManualMap.get(st.id) ?? 0,
    })),
  });
}
