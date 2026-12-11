import { getPool, withTransaction } from '../db.js';
import type {
  EfficiencyReportTimelineBucketDto,
  EfficiencyReportVehicleRowDto,
  FinancialAiDeadheadComparisonDto,
  FinancialControllingDimensionRowDto,
  FinancialControllingReportDto,
  FinancialHeatmapCellDto,
  FinancialTimelinePointDto,
  InstructorCostProfileDto,
  LessonStatus,
  LicenseClass,
  RideCategory,
  SchoolFinancialSettingsDto,
  SchoolTariffRateDto,
  TariffLicenseClassKey,
  VehicleCostProfileDto,
} from '../types.js';
import { getIsoWeekKey, getWeekday, normalizePgTime, timeToMinutes } from './dateUtils.js';
import type {
  EfficiencyReportInstructorInput,
  EfficiencyReportRideInput,
  EfficiencyReportVehicleInput,
} from './efficiencyReports.js';

export type QueryRunner = {
  query: (sql: string, params?: unknown[]) => Promise<{ rows: any[]; rowCount?: number | null }>;
};

export const TARIFF_LICENSE_CLASSES: TariffLicenseClassKey[] = [
  'DEFAULT',
  'B',
  'B197',
  'B78',
  'BE',
  'A',
  'A2',
  'A1',
  'AM',
];

const PRODUCTIVE_STATUSES = new Set<LessonStatus>(['completed', 'draft', 'confirmed', 'locked']);

const HEATMAP_SLOTS: Array<{ key: string; label: string; minStart: number; minEnd: number }> = [
  { key: '07-09', label: '07:00–09:00', minStart: 0, minEnd: 9 * 60 },
  { key: '09-11', label: '09:00–11:00', minStart: 9 * 60, minEnd: 11 * 60 },
  { key: '11-13', label: '11:00–13:00', minStart: 11 * 60, minEnd: 13 * 60 },
  { key: '13-15', label: '13:00–15:00', minStart: 13 * 60, minEnd: 15 * 60 },
  { key: '15-17', label: '15:00–17:00', minStart: 15 * 60, minEnd: 17 * 60 },
  { key: '17-21', label: '17:00–21:00', minStart: 17 * 60, minEnd: 24 * 60 },
];

const WEEKDAY_META: Array<{ num: number; label: string }> = [
  { num: 1, label: 'Mo' },
  { num: 2, label: 'Di' },
  { num: 3, label: 'Mi' },
  { num: 4, label: 'Do' },
  { num: 5, label: 'Fr' },
  { num: 6, label: 'Sa' },
  { num: 7, label: 'So' },
];

function round1(val: number): number {
  return Math.round(val * 10) / 10;
}

function round2(val: number): number {
  return Math.round(val * 100) / 100;
}

export function buildDefaultTariffRate(
  licenseClass: TariffLicenseClassKey,
  avgUnitRevenueEur: number | null,
): SchoolTariffRateDto {
  const base =
    avgUnitRevenueEur !== null && Number.isFinite(avgUnitRevenueEur) && avgUnitRevenueEur > 0
      ? round2(avgUnitRevenueEur)
      : 62;
  const isTrailerOrMoto = ['BE', 'A', 'A2', 'A1', 'AM'].includes(licenseClass);
  const reg = isTrailerOrMoto ? round2(base + 8) : base;
  return {
    licenseClass,
    regularUnitEur: reg,
    specialOverlandUnitEur: round2(reg + 10),
    specialHighwayUnitEur: round2(reg + 10),
    specialNightUnitEur: round2(reg + 13),
    specialClassUnitEur: round2(reg + 13),
    practicalExamFeeEur: isTrailerOrMoto ? 215 : 195,
    cancellationFeeUnitEur: round2(Math.max(40, reg * 0.9)),
  };
}

export async function loadSchoolFinancialSettings(
  schoolId: string,
  db: QueryRunner = getPool(),
): Promise<SchoolFinancialSettingsDto> {
  const [schoolRes, tariffRes, vehCostRes, instCostRes, vehiclesRes, instructorsRes] =
    await Promise.all([
      db
        .query(`SELECT avg_unit_revenue_eur FROM driving_schools WHERE id = $1 LIMIT 1`, [schoolId])
        .catch(() => ({ rows: [] })),
      db
        .query(
          `SELECT license_class, regular_unit_eur, special_overland_unit_eur,
                  special_highway_unit_eur, special_night_unit_eur, special_class_unit_eur,
                  practical_exam_fee_eur, cancellation_fee_unit_eur, updated_at
             FROM school_tariff_rates
            WHERE school_id = $1`,
          [schoolId],
        )
        .catch(() => ({ rows: [] })),
      db
        .query(
          `SELECT vehicle_id, cost_per_km_eur, monthly_fixed_cost_eur,
                  estimated_lesson_km_per_unit, updated_at
             FROM vehicle_cost_profiles
            WHERE school_id = $1`,
          [schoolId],
        )
        .catch(() => ({ rows: [] })),
      db
        .query(
          `SELECT instructor_id, teaching_hourly_cost_eur, idle_hourly_cost_eur,
                  monthly_fixed_overhead_eur, updated_at
             FROM instructor_cost_profiles
            WHERE school_id = $1`,
          [schoolId],
        )
        .catch(() => ({ rows: [] })),
      db
        .query(`SELECT id, code, label FROM vehicles WHERE school_id = $1 ORDER BY code ASC`, [
          schoolId,
        ])
        .catch(() => ({ rows: [] })),
      db
        .query(
          `SELECT id, full_name
             FROM users
            WHERE school_id = $1 AND role IN ('school_admin', 'instructor')
            ORDER BY full_name ASC`,
          [schoolId],
        )
        .catch(() => ({ rows: [] })),
    ]);

  const rawAvg = schoolRes.rows[0]?.avg_unit_revenue_eur;
  const defaultAvgUnitRevenueEur =
    rawAvg !== null && rawAvg !== undefined && Number.isFinite(Number(rawAvg))
      ? Number(rawAvg)
      : null;

  const tariffMap = new Map<TariffLicenseClassKey, SchoolTariffRateDto>();
  let latestUpdatedAt: string | null = null;
  const trackUpdatedAt = (val: unknown) => {
    if (!val) return;
    const iso = new Date(String(val)).toISOString();
    if (!latestUpdatedAt || iso > latestUpdatedAt) {
      latestUpdatedAt = iso;
    }
  };

  for (const r of tariffRes.rows) {
    const key = String(r.license_class) as TariffLicenseClassKey;
    trackUpdatedAt(r.updated_at);
    tariffMap.set(key, {
      licenseClass: key,
      regularUnitEur: Number(r.regular_unit_eur ?? 62),
      specialOverlandUnitEur: Number(r.special_overland_unit_eur ?? 72),
      specialHighwayUnitEur: Number(r.special_highway_unit_eur ?? 72),
      specialNightUnitEur: Number(r.special_night_unit_eur ?? 75),
      specialClassUnitEur: Number(r.special_class_unit_eur ?? 75),
      practicalExamFeeEur: Number(r.practical_exam_fee_eur ?? 195),
      cancellationFeeUnitEur: Number(r.cancellation_fee_unit_eur ?? 55),
    });
  }

  const tariffRates: SchoolTariffRateDto[] = TARIFF_LICENSE_CLASSES.map(
    (lc) => tariffMap.get(lc) ?? buildDefaultTariffRate(lc, defaultAvgUnitRevenueEur),
  );

  const vehProfileById = new Map<string, Record<string, unknown>>();
  for (const r of vehCostRes.rows) {
    trackUpdatedAt(r.updated_at);
    vehProfileById.set(String(r.vehicle_id), r);
  }
  const vehicleCostProfiles: VehicleCostProfileDto[] = vehiclesRes.rows.map((v) => {
    const vid = String(v.id);
    const saved = vehProfileById.get(vid);
    return {
      vehicleId: vid,
      vehicleCode: String(v.code ?? ''),
      vehicleLabel: String(v.label ?? ''),
      costPerKmEur: saved ? Number(saved.cost_per_km_eur ?? 0.42) : 0.42,
      monthlyFixedCostEur: saved ? Number(saved.monthly_fixed_cost_eur ?? 650) : 650,
      estimatedLessonKmPerUnit: saved ? Number(saved.estimated_lesson_km_per_unit ?? 18) : 18,
    };
  });
  for (const [vid, saved] of vehProfileById.entries()) {
    if (!vehicleCostProfiles.some((v) => v.vehicleId === vid)) {
      vehicleCostProfiles.push({
        vehicleId: vid,
        costPerKmEur: Number(saved.cost_per_km_eur ?? 0.42),
        monthlyFixedCostEur: Number(saved.monthly_fixed_cost_eur ?? 650),
        estimatedLessonKmPerUnit: Number(saved.estimated_lesson_km_per_unit ?? 18),
      });
    }
  }

  const instProfileById = new Map<string, Record<string, unknown>>();
  for (const r of instCostRes.rows) {
    trackUpdatedAt(r.updated_at);
    instProfileById.set(String(r.instructor_id), r);
  }
  const instructorCostProfiles: InstructorCostProfileDto[] = instructorsRes.rows.map((i) => {
    const iid = String(i.id);
    const saved = instProfileById.get(iid);
    return {
      instructorId: iid,
      instructorName: String(i.full_name ?? ''),
      teachingHourlyCostEur: saved ? Number(saved.teaching_hourly_cost_eur ?? 32) : 32,
      idleHourlyCostEur: saved ? Number(saved.idle_hourly_cost_eur ?? 26) : 26,
      monthlyFixedOverheadEur: saved ? Number(saved.monthly_fixed_overhead_eur ?? 0) : 0,
    };
  });
  for (const [iid, saved] of instProfileById.entries()) {
    if (!instructorCostProfiles.some((i) => i.instructorId === iid)) {
      instructorCostProfiles.push({
        instructorId: iid,
        teachingHourlyCostEur: Number(saved.teaching_hourly_cost_eur ?? 32),
        idleHourlyCostEur: Number(saved.idle_hourly_cost_eur ?? 26),
        monthlyFixedOverheadEur: Number(saved.monthly_fixed_overhead_eur ?? 0),
      });
    }
  }

  return {
    schoolId,
    defaultAvgUnitRevenueEur,
    tariffRates,
    vehicleCostProfiles,
    instructorCostProfiles,
    updatedAt: latestUpdatedAt,
  };
}

export async function saveSchoolFinancialSettings(
  schoolId: string,
  payload: {
    tariffRates?: SchoolTariffRateDto[];
    vehicleCostProfiles?: VehicleCostProfileDto[];
    instructorCostProfiles?: InstructorCostProfileDto[];
  },
  db?: QueryRunner,
): Promise<SchoolFinancialSettingsDto> {
  const exec = async (runner: QueryRunner) => {
    if (Array.isArray(payload.tariffRates)) {
      for (const tr of payload.tariffRates) {
        await runner.query(
          `INSERT INTO school_tariff_rates (
             school_id, license_class, regular_unit_eur, special_overland_unit_eur,
             special_highway_unit_eur, special_night_unit_eur, special_class_unit_eur,
             practical_exam_fee_eur, cancellation_fee_unit_eur, created_at, updated_at
           )
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,NOW(),NOW())
           ON CONFLICT (school_id, license_class)
           DO UPDATE SET
             regular_unit_eur = EXCLUDED.regular_unit_eur,
             special_overland_unit_eur = EXCLUDED.special_overland_unit_eur,
             special_highway_unit_eur = EXCLUDED.special_highway_unit_eur,
             special_night_unit_eur = EXCLUDED.special_night_unit_eur,
             special_class_unit_eur = EXCLUDED.special_class_unit_eur,
             practical_exam_fee_eur = EXCLUDED.practical_exam_fee_eur,
             cancellation_fee_unit_eur = EXCLUDED.cancellation_fee_unit_eur,
             updated_at = NOW()`,
          [
            schoolId,
            tr.licenseClass,
            round2(Math.max(0, tr.regularUnitEur)),
            round2(Math.max(0, tr.specialOverlandUnitEur)),
            round2(Math.max(0, tr.specialHighwayUnitEur)),
            round2(Math.max(0, tr.specialNightUnitEur)),
            round2(Math.max(0, tr.specialClassUnitEur)),
            round2(Math.max(0, tr.practicalExamFeeEur)),
            round2(Math.max(0, tr.cancellationFeeUnitEur)),
          ],
        );
      }
    }

    if (Array.isArray(payload.vehicleCostProfiles) && payload.vehicleCostProfiles.length > 0) {
      const vehCheck = await runner.query(
        `SELECT id FROM vehicles WHERE school_id = $1`,
        [schoolId],
      );
      const validVehIds = new Set(vehCheck.rows.map((r) => String(r.id)));
      for (const vp of payload.vehicleCostProfiles) {
        if (!validVehIds.has(vp.vehicleId)) continue;
        await runner.query(
          `INSERT INTO vehicle_cost_profiles (
             school_id, vehicle_id, cost_per_km_eur, monthly_fixed_cost_eur,
             estimated_lesson_km_per_unit, created_at, updated_at
           )
           VALUES ($1,$2,$3,$4,$5,NOW(),NOW())
           ON CONFLICT (school_id, vehicle_id)
           DO UPDATE SET
             cost_per_km_eur = EXCLUDED.cost_per_km_eur,
             monthly_fixed_cost_eur = EXCLUDED.monthly_fixed_cost_eur,
             estimated_lesson_km_per_unit = EXCLUDED.estimated_lesson_km_per_unit,
             updated_at = NOW()`,
          [
            schoolId,
            vp.vehicleId,
            Number(Math.max(0, vp.costPerKmEur).toFixed(4)),
            round2(Math.max(0, vp.monthlyFixedCostEur)),
            round2(Math.max(0, vp.estimatedLessonKmPerUnit)),
          ],
        );
      }
    }

    if (
      Array.isArray(payload.instructorCostProfiles) &&
      payload.instructorCostProfiles.length > 0
    ) {
      const instCheck = await runner.query(
        `SELECT id FROM users WHERE school_id = $1 AND role IN ('school_admin', 'instructor')`,
        [schoolId],
      );
      const validInstIds = new Set(instCheck.rows.map((r) => String(r.id)));
      for (const ip of payload.instructorCostProfiles) {
        if (!validInstIds.has(ip.instructorId)) continue;
        await runner.query(
          `INSERT INTO instructor_cost_profiles (
             school_id, instructor_id, teaching_hourly_cost_eur, idle_hourly_cost_eur,
             monthly_fixed_overhead_eur, created_at, updated_at
           )
           VALUES ($1,$2,$3,$4,$5,NOW(),NOW())
           ON CONFLICT (school_id, instructor_id)
           DO UPDATE SET
             teaching_hourly_cost_eur = EXCLUDED.teaching_hourly_cost_eur,
             idle_hourly_cost_eur = EXCLUDED.idle_hourly_cost_eur,
             monthly_fixed_overhead_eur = EXCLUDED.monthly_fixed_overhead_eur,
             updated_at = NOW()`,
          [
            schoolId,
            ip.instructorId,
            round2(Math.max(0, ip.teachingHourlyCostEur)),
            round2(Math.max(0, ip.idleHourlyCostEur)),
            round2(Math.max(0, ip.monthlyFixedOverheadEur)),
          ],
        );
      }
    }
  };

  if (db) {
    await exec(db);
    return loadSchoolFinancialSettings(schoolId, db);
  }
  await withTransaction(async (client) => {
    await exec(client);
  });
  return loadSchoolFinancialSettings(schoolId);
}

interface DimensionAccumulator {
  key: string;
  label: string;
  sublabel?: string | null;
  ridesCount: number;
  productiveMin: number;
  deadheadMin: number;
  deadheadKm: number;
  idleGapMin: number;
  trainingKm: number;
  utilizationPercent: number | null;
  lessonRevenueEur: number;
  examRevenueEur: number;
  cancellationFeeRevenueEur: number;
  variableVehicleCostEur: number;
  deadheadVehicleCostEur: number;
  teachingPersonnelCostEur: number;
  idleAndDeadheadPersonnelCostEur: number;
  deadheadTotalCostEur: number;
  fixedCostEur: number;
}

function makeDimAcc(
  key: string,
  label: string,
  sublabel: string | null = null,
  utilizationPercent: number | null = null,
): DimensionAccumulator {
  return {
    key,
    label,
    sublabel,
    ridesCount: 0,
    productiveMin: 0,
    deadheadMin: 0,
    deadheadKm: 0,
    idleGapMin: 0,
    trainingKm: 0,
    utilizationPercent,
    lessonRevenueEur: 0,
    examRevenueEur: 0,
    cancellationFeeRevenueEur: 0,
    variableVehicleCostEur: 0,
    deadheadVehicleCostEur: 0,
    teachingPersonnelCostEur: 0,
    idleAndDeadheadPersonnelCostEur: 0,
    deadheadTotalCostEur: 0,
    fixedCostEur: 0,
  };
}

function finalizeDimRow(acc: DimensionAccumulator): FinancialControllingDimensionRowDto {
  const revenueEur = round2(
    acc.lessonRevenueEur + acc.examRevenueEur + acc.cancellationFeeRevenueEur,
  );
  const variableVehicleCostEur = round2(acc.variableVehicleCostEur);
  const teachingPersonnelCostEur = round2(acc.teachingPersonnelCostEur);
  const idleAndDeadheadPersonnelCostEur = round2(acc.idleAndDeadheadPersonnelCostEur);
  const db1 = round2(
    revenueEur -
      variableVehicleCostEur -
      teachingPersonnelCostEur -
      idleAndDeadheadPersonnelCostEur,
  );
  const fixedCostEur = round2(acc.fixedCostEur);
  const db2 = round2(db1 - fixedCostEur);

  return {
    key: acc.key,
    label: acc.label,
    sublabel: acc.sublabel ?? null,
    ridesCount: acc.ridesCount,
    productiveMin: Math.round(acc.productiveMin),
    productiveUnits: round2(acc.productiveMin / 45),
    deadheadMin: Math.round(acc.deadheadMin),
    deadheadKm: round1(acc.deadheadKm),
    idleGapMin: Math.round(acc.idleGapMin),
    trainingKm: round1(acc.trainingKm),
    utilizationPercent: acc.utilizationPercent,
    revenueEur,
    lessonRevenueEur: round2(acc.lessonRevenueEur),
    examRevenueEur: round2(acc.examRevenueEur),
    cancellationFeeRevenueEur: round2(acc.cancellationFeeRevenueEur),
    variableVehicleCostEur,
    deadheadVehicleCostEur: round2(acc.deadheadVehicleCostEur),
    teachingPersonnelCostEur,
    idleAndDeadheadPersonnelCostEur,
    deadheadTotalCostEur: round2(acc.deadheadTotalCostEur),
    contributionMargin1Eur: db1,
    margin1Percent: revenueEur > 0 ? round1((db1 / revenueEur) * 100) : null,
    fixedCostEur,
    contributionMargin2Eur: db2,
    margin2Percent: revenueEur > 0 ? round1((db2 / revenueEur) * 100) : null,
  };
}

function resolveTariff(
  tariffByClass: Map<TariffLicenseClassKey, SchoolTariffRateDto>,
  licenseClass: LicenseClass | null | undefined,
  avgUnitRevenueEur: number | null,
): SchoolTariffRateDto {
  if (licenseClass && tariffByClass.has(licenseClass)) {
    return tariffByClass.get(licenseClass)!;
  }
  if (tariffByClass.has('DEFAULT')) {
    return tariffByClass.get('DEFAULT')!;
  }
  return buildDefaultTariffRate(licenseClass ?? 'DEFAULT', avgUnitRevenueEur);
}

function unitRateForCategory(tariff: SchoolTariffRateDto, cat: RideCategory): number {
  if (cat === 'overland') return tariff.specialOverlandUnitEur;
  if (cat === 'highway') return tariff.specialHighwayUnitEur;
  if (cat === 'night') return tariff.specialNightUnitEur;
  if (cat === 'special_class') return tariff.specialClassUnitEur;
  return tariff.regularUnitEur;
}

export function computeFinancialControlling(input: {
  daysCount: number;
  avgUnitRevenueEur: number | null;
  settings: SchoolFinancialSettingsDto | null;
  rides: EfficiencyReportRideInput[];
  instructors: EfficiencyReportInstructorInput[];
  vehicles: EfficiencyReportVehicleInput[];
  fleetRows: EfficiencyReportVehicleRowDto[];
  branches?: Array<{ id: string; name: string }>;
  timelineGranularity: 'day' | 'week';
  timelineBuckets: EfficiencyReportTimelineBucketDto[];
}): FinancialControllingReportDto {
  const periodMonths = round2(Math.max(1, input.daysCount) / 30.4375);

  const tariffByClass = new Map<TariffLicenseClassKey, SchoolTariffRateDto>();
  for (const tr of input.settings?.tariffRates ?? []) {
    tariffByClass.set(tr.licenseClass, tr);
  }
  const vehCostById = new Map<string, VehicleCostProfileDto>();
  for (const vp of input.settings?.vehicleCostProfiles ?? []) {
    vehCostById.set(vp.vehicleId, vp);
  }
  const instCostById = new Map<string, InstructorCostProfileDto>();
  for (const ip of input.settings?.instructorCostProfiles ?? []) {
    instCostById.set(ip.instructorId, ip);
  }

  const instNameById = new Map(input.instructors.map((i) => [i.id, i.fullName]));
  const vehById = new Map(input.vehicles.map((v) => [v.id, v]));
  const fleetRowById = new Map(input.fleetRows.map((fr) => [fr.vehicleId, fr]));
  const branchNameById = new Map((input.branches ?? []).map((b) => [b.id, b.name]));

  const instAccMap = new Map<string, DimensionAccumulator>();
  const vehAccMap = new Map<string, DimensionAccumulator>();
  const branchAccMap = new Map<string, DimensionAccumulator>();
  const classAccMap = new Map<string, DimensionAccumulator>();

  for (const inst of input.instructors) {
    instAccMap.set(inst.id, makeDimAcc(inst.id, inst.fullName));
  }
  for (const v of input.vehicles) {
    const fr = fleetRowById.get(v.id);
    vehAccMap.set(
      v.id,
      makeDimAcc(v.id, `${v.code} · ${v.label}`, v.code, fr ? fr.utilizationPercent : null),
    );
  }

  // Timeline accumulators
  const timelineAccMap = new Map<
    string,
    {
      bucketKey: string;
      label: string;
      revenueEur: number;
      variableCostEur: number;
      deadheadCostEur: number;
      fixedCostEur: number;
    }
  >();
  for (const tb of input.timelineBuckets) {
    timelineAccMap.set(tb.bucketKey, {
      bucketKey: tb.bucketKey,
      label: tb.label,
      revenueEur: 0,
      variableCostEur: 0,
      deadheadCostEur: 0,
      fixedCostEur: 0,
    });
  }

  // Heatmap accumulators
  const heatmapMap = new Map<
    string,
    {
      weekday: number;
      weekdayLabel: string;
      slotKey: string;
      slotLabel: string;
      ridesCount: number;
      productiveMin: number;
      deadheadMin: number;
      revenueEur: number;
      variableCostEur: number;
      deadheadCostEur: number;
    }
  >();
  for (const wd of WEEKDAY_META) {
    for (const sl of HEATMAP_SLOTS) {
      heatmapMap.set(`${wd.num}:${sl.key}`, {
        weekday: wd.num,
        weekdayLabel: wd.label,
        slotKey: sl.key,
        slotLabel: sl.label,
        ridesCount: 0,
        productiveMin: 0,
        deadheadMin: 0,
        revenueEur: 0,
        variableCostEur: 0,
        deadheadCostEur: 0,
      });
    }
  }

  const getOrMakeInst = (id: string, fallbackName?: string | null) => {
    let acc = instAccMap.get(id);
    if (!acc) {
      acc = makeDimAcc(id, fallbackName?.trim() || instNameById.get(id) || 'Fahrlehrer');
      instAccMap.set(id, acc);
    }
    return acc;
  };
  const getOrMakeVeh = (id: string) => {
    let acc = vehAccMap.get(id);
    if (!acc) {
      const v = vehById.get(id);
      const fr = fleetRowById.get(id);
      acc = makeDimAcc(
        id,
        v ? `${v.code} · ${v.label}` : 'Fahrzeug',
        v?.code ?? null,
        fr ? fr.utilizationPercent : null,
      );
      vehAccMap.set(id, acc);
    }
    return acc;
  };
  const getOrMakeBranch = (branchId: string | null) => {
    const key = branchId || '__default_branch__';
    const label = branchId ? branchNameById.get(branchId) || 'Filiale' : 'Ohne Filialzuordnung';
    let acc = branchAccMap.get(key);
    if (!acc) {
      acc = makeDimAcc(key, label);
      branchAccMap.set(key, acc);
    }
    return acc;
  };
  const getOrMakeClass = (lc: LicenseClass | null | undefined) => {
    const key = lc || 'B';
    let acc = classAccMap.get(key);
    if (!acc) {
      acc = makeDimAcc(key, `Klasse ${key}`);
      classAccMap.set(key, acc);
    }
    return acc;
  };

  let totalLessonRev = 0;
  let totalExamRev = 0;
  let totalCancelFeeRev = 0;
  let totalVarVehCost = 0;
  let totalTrainingKm = 0;
  let totalDeadheadKm = 0;
  let totalDeadheadMin = 0;
  let totalIdleGapMin = 0;
  let totalProductiveMin = 0;
  let totalDeadheadVehCost = 0;
  let totalTeachPersCost = 0;
  let totalIdleDeadheadPersCost = 0;
  let totalDeadheadCost = 0;

  let aiRidesCount = 0;
  let aiDeadheadMin = 0;
  let aiDeadheadKm = 0;
  let aiDeadheadCost = 0;
  let manualRidesCount = 0;
  let manualDeadheadMin = 0;
  let manualDeadheadKm = 0;
  let manualDeadheadCost = 0;

  // Road minutes per vehicle per instructor/branch/class/bucket for fixed cost allocation
  const vehRoadMinTotal = new Map<string, number>();
  const vehRoadMinByInst = new Map<string, Map<string, number>>();
  const vehRoadMinByBranch = new Map<string, Map<string, number>>();
  const vehRoadMinByClass = new Map<string, Map<string, number>>();
  const vehRoadMinByBucket = new Map<string, Map<string, number>>();

  const addRoadShare = (
    map: Map<string, Map<string, number>>,
    vehId: string,
    dimKey: string,
    mins: number,
  ) => {
    if (mins <= 0) return;
    let inner = map.get(vehId);
    if (!inner) {
      inner = new Map<string, number>();
      map.set(vehId, inner);
    }
    inner.set(dimKey, (inner.get(dimKey) ?? 0) + mins);
  };

  // Accumulate ride financials
  const ridesByInstDate = new Map<string, EfficiencyReportRideInput[]>();

  for (const r of input.rides) {
    const lc: LicenseClass = r.studentLicenseClass ?? 'B';
    const tariff = resolveTariff(tariffByClass, lc, input.avgUnitRevenueEur);
    const vehCost = r.vehicleId
      ? vehCostById.get(r.vehicleId) ?? {
          vehicleId: r.vehicleId,
          costPerKmEur: 0.42,
          monthlyFixedCostEur: 650,
          estimatedLessonKmPerUnit: 18,
        }
      : {
          vehicleId: '__none__',
          costPerKmEur: 0.42,
          monthlyFixedCostEur: 0,
          estimatedLessonKmPerUnit: 18,
        };
    const instCost = instCostById.get(r.instructorId) ?? {
      instructorId: r.instructorId,
      teachingHourlyCostEur: 32,
      idleHourlyCostEur: 26,
      monthlyFixedOverheadEur: 0,
    };

    const instAcc = getOrMakeInst(r.instructorId, r.instructorName);
    const branchAcc = getOrMakeBranch(r.branchId ?? null);
    const classAcc = getOrMakeClass(lc);
    const vehAcc = r.vehicleId ? getOrMakeVeh(r.vehicleId) : null;
    const bucketKey = input.timelineGranularity === 'day' ? r.date : getIsoWeekKey(r.date);
    const tlAcc = timelineAccMap.get(bucketKey);

    if (r.status === 'cancelled_billable') {
      const units = Math.max(0.5, (r.durationMin || 45) / 45);
      const feeRev = units * tariff.cancellationFeeUnitEur;
      totalCancelFeeRev += feeRev;
      for (const acc of [instAcc, branchAcc, classAcc, ...(vehAcc ? [vehAcc] : [])]) {
        acc.cancellationFeeRevenueEur += feeRev;
      }
      if (tlAcc) {
        tlAcc.revenueEur += feeRev;
      }
      continue;
    }

    if (!PRODUCTIVE_STATUSES.has(r.status)) continue;

    const listKey = `${r.instructorId}:${r.date}`;
    const arr = ridesByInstDate.get(listKey) ?? [];
    arr.push(r);
    ridesByInstDate.set(listKey, arr);

    const durMin = Math.max(0, r.durationMin || 0);
    const units = durMin / 45;
    const dhMin = Math.max(0, r.estimatedDeadheadMin || 0);
    const dhKm =
      r.estimatedDeadheadKm > 0
        ? Number(r.estimatedDeadheadKm)
        : dhMin > 0
          ? dhMin * 0.65
          : 0;
    const trainKm = units * vehCost.estimatedLessonKmPerUnit;

    const isExam = r.category === 'practical_exam';
    const lessonRev = isExam ? 0 : units * unitRateForCategory(tariff, r.category);
    const examRev = isExam ? tariff.practicalExamFeeEur : 0;
    const rideRev = lessonRev + examRev;

    const dhVehCost = dhKm * vehCost.costPerKmEur;
    const varVehCost = (trainKm + dhKm) * vehCost.costPerKmEur;
    const teachPersCost = (durMin / 60) * instCost.teachingHourlyCostEur;
    const dhPersCost = (dhMin / 60) * instCost.idleHourlyCostEur;
    const dhTotalCost = dhVehCost + dhPersCost;

    totalLessonRev += lessonRev;
    totalExamRev += examRev;
    totalVarVehCost += varVehCost;
    totalTrainingKm += trainKm;
    totalDeadheadKm += dhKm;
    totalDeadheadMin += dhMin;
    totalProductiveMin += durMin;
    totalDeadheadVehCost += dhVehCost;
    totalTeachPersCost += teachPersCost;
    totalIdleDeadheadPersCost += dhPersCost;
    totalDeadheadCost += dhTotalCost;

    if (r.source === 'ai') {
      aiRidesCount += 1;
      aiDeadheadMin += dhMin;
      aiDeadheadKm += dhKm;
      aiDeadheadCost += dhTotalCost;
    } else {
      manualRidesCount += 1;
      manualDeadheadMin += dhMin;
      manualDeadheadKm += dhKm;
      manualDeadheadCost += dhTotalCost;
    }

    const targets: DimensionAccumulator[] = [instAcc, branchAcc, classAcc];
    if (vehAcc) targets.push(vehAcc);
    for (const acc of targets) {
      acc.ridesCount += 1;
      acc.productiveMin += durMin;
      acc.deadheadMin += dhMin;
      acc.deadheadKm += dhKm;
      acc.trainingKm += trainKm;
      acc.lessonRevenueEur += lessonRev;
      acc.examRevenueEur += examRev;
      acc.variableVehicleCostEur += varVehCost;
      acc.deadheadVehicleCostEur += dhVehCost;
      acc.teachingPersonnelCostEur += teachPersCost;
      acc.idleAndDeadheadPersonnelCostEur += dhPersCost;
      acc.deadheadTotalCostEur += dhTotalCost;
    }

    if (r.vehicleId) {
      const roadMin = Math.max(1, durMin + dhMin);
      vehRoadMinTotal.set(r.vehicleId, (vehRoadMinTotal.get(r.vehicleId) ?? 0) + roadMin);
      addRoadShare(vehRoadMinByInst, r.vehicleId, instAcc.key, roadMin);
      addRoadShare(vehRoadMinByBranch, r.vehicleId, branchAcc.key, roadMin);
      addRoadShare(vehRoadMinByClass, r.vehicleId, classAcc.key, roadMin);
      addRoadShare(vehRoadMinByBucket, r.vehicleId, bucketKey, roadMin);
    }

    if (tlAcc) {
      tlAcc.revenueEur += rideRev;
      tlAcc.variableCostEur += varVehCost + teachPersCost + dhPersCost;
      tlAcc.deadheadCostEur += dhTotalCost;
    }

    // Heatmap mapping
    const wdKey = getWeekday(r.date);
    const wdNum = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'].indexOf(wdKey) + 1;
    const startMin = r.startTime ? timeToMinutes(normalizePgTime(r.startTime)) : 9 * 60;
    const slot =
      HEATMAP_SLOTS.find((s) => startMin >= s.minStart && startMin < s.minEnd) ??
      HEATMAP_SLOTS[1];
    const cell = heatmapMap.get(`${wdNum}:${slot.key}`);
    if (cell) {
      cell.ridesCount += 1;
      cell.productiveMin += durMin;
      cell.deadheadMin += dhMin;
      cell.revenueEur += rideRev;
      cell.variableCostEur += varVehCost + teachPersCost + dhPersCost;
      cell.deadheadCostEur += dhTotalCost;
    }
  }

  // Intra-day unpaid idle gap detection per (instructor, date)
  for (const [, dayRides] of ridesByInstDate.entries()) {
    const withStart = dayRides
      .filter((r) => Boolean(r.startTime))
      .sort(
        (a, b) =>
          timeToMinutes(normalizePgTime(a.startTime!)) -
          timeToMinutes(normalizePgTime(b.startTime!)),
      );
    for (let idx = 1; idx < withStart.length; idx += 1) {
      const prev = withStart[idx - 1];
      const next = withStart[idx];
      const prevEnd =
        timeToMinutes(normalizePgTime(prev.startTime!)) + Math.max(0, prev.durationMin || 0);
      const nextStart = timeToMinutes(normalizePgTime(next.startTime!));
      const nextDh = Math.max(0, next.estimatedDeadheadMin || 0);
      const rawGap = nextStart - prevEnd - nextDh;
      if (rawGap > 0 && rawGap <= 180) {
        const gapMin = Math.min(rawGap, 120);
        const instCost = instCostById.get(next.instructorId) ?? {
          instructorId: next.instructorId,
          teachingHourlyCostEur: 32,
          idleHourlyCostEur: 26,
          monthlyFixedOverheadEur: 0,
        };
        const gapCost = (gapMin / 60) * instCost.idleHourlyCostEur;
        totalIdleGapMin += gapMin;
        totalIdleDeadheadPersCost += gapCost;

        const instAcc = getOrMakeInst(next.instructorId, next.instructorName);
        const branchAcc = getOrMakeBranch(next.branchId ?? null);
        const classAcc = getOrMakeClass(next.studentLicenseClass ?? 'B');
        const vehAcc = next.vehicleId ? getOrMakeVeh(next.vehicleId) : null;
        for (const acc of [instAcc, branchAcc, classAcc, ...(vehAcc ? [vehAcc] : [])]) {
          acc.idleGapMin += gapMin;
          acc.idleAndDeadheadPersonnelCostEur += gapCost;
        }
        const bk = input.timelineGranularity === 'day' ? next.date : getIsoWeekKey(next.date);
        const tlAcc = timelineAccMap.get(bk);
        if (tlAcc) tlAcc.variableCostEur += gapCost;
      }
    }
  }

  // Fixed cost allocation (vehicles & instructor monthly overhead)
  let totalFixedVehicleCost = 0;
  let totalFixedPersonnelCost = 0;

  for (const v of input.vehicles) {
    const acc = getOrMakeVeh(v.id);
    const totalVehRoad = vehRoadMinTotal.get(v.id) ?? 0;
    if (!v.isActive && totalVehRoad === 0) continue;
    const prof = vehCostById.get(v.id);
    const fixedPeriod = (prof ? prof.monthlyFixedCostEur : 650) * periodMonths;
    totalFixedVehicleCost += fixedPeriod;
    acc.fixedCostEur += fixedPeriod;

    if (totalVehRoad > 0 && fixedPeriod > 0) {
      const instShares = vehRoadMinByInst.get(v.id);
      if (instShares) {
        for (const [instId, mins] of instShares.entries()) {
          const iAcc = instAccMap.get(instId);
          if (iAcc) iAcc.fixedCostEur += fixedPeriod * (mins / totalVehRoad);
        }
      }
      const brShares = vehRoadMinByBranch.get(v.id);
      if (brShares) {
        for (const [brKey, mins] of brShares.entries()) {
          const bAcc = branchAccMap.get(brKey);
          if (bAcc) bAcc.fixedCostEur += fixedPeriod * (mins / totalVehRoad);
        }
      }
      const clShares = vehRoadMinByClass.get(v.id);
      if (clShares) {
        for (const [clKey, mins] of clShares.entries()) {
          const cAcc = classAccMap.get(clKey);
          if (cAcc) cAcc.fixedCostEur += fixedPeriod * (mins / totalVehRoad);
        }
      }
      const tlShares = vehRoadMinByBucket.get(v.id);
      if (tlShares) {
        for (const [bk, mins] of tlShares.entries()) {
          const tlAcc = timelineAccMap.get(bk);
          if (tlAcc) tlAcc.fixedCostEur += fixedPeriod * (mins / totalVehRoad);
        }
      }
    }
  }

  const totalInstRoadAll = Array.from(instAccMap.values()).reduce(
    (s, a) => s + a.productiveMin + a.deadheadMin,
    0,
  );
  for (const inst of input.instructors) {
    const acc = getOrMakeInst(inst.id, inst.fullName);
    if (!inst.isActive && acc.productiveMin === 0) continue;
    const prof = instCostById.get(inst.id);
    const fixedOver = (prof ? prof.monthlyFixedOverheadEur : 0) * periodMonths;
    totalFixedPersonnelCost += fixedOver;
    acc.fixedCostEur += fixedOver;
  }
  if (totalFixedPersonnelCost > 0 && totalInstRoadAll > 0) {
    const bucketCount = Math.max(1, timelineAccMap.size);
    for (const tlAcc of timelineAccMap.values()) {
      tlAcc.fixedCostEur += totalFixedPersonnelCost / bucketCount;
    }
  }

  const totalRevenue = round2(totalLessonRev + totalExamRev + totalCancelFeeRev);
  const totalFixedCost = round2(totalFixedVehicleCost + totalFixedPersonnelCost);
  const totalDb1 = round2(
    totalRevenue -
      round2(totalVarVehCost) -
      round2(totalTeachPersCost) -
      round2(totalIdleDeadheadPersCost),
  );
  const totalDb2 = round2(totalDb1 - totalFixedCost);
  const totalWorkedMin = totalProductiveMin + totalDeadheadMin + totalIdleGapMin;

  const aiAvgDhMin = aiRidesCount > 0 ? round1(aiDeadheadMin / aiRidesCount) : null;
  const manAvgDhMin = manualRidesCount > 0 ? round1(manualDeadheadMin / manualRidesCount) : null;
  const aiAvgDhKm = aiRidesCount > 0 ? round1(aiDeadheadKm / aiRidesCount) : null;
  const manAvgDhKm = manualRidesCount > 0 ? round1(manualDeadheadKm / manualRidesCount) : null;
  const aiAvgCost = aiRidesCount > 0 ? aiDeadheadCost / aiRidesCount : 0;
  const manAvgCost = manualRidesCount > 0 ? manualDeadheadCost / manualRidesCount : 0;
  const estSavings =
    aiRidesCount > 0 && manualRidesCount > 0
      ? round2(Math.max(0, (manAvgCost - aiAvgCost) * aiRidesCount))
      : 0;

  const aiVsManualDeadhead: FinancialAiDeadheadComparisonDto = {
    aiRidesCount,
    manualRidesCount,
    aiAvgDeadheadMin: aiAvgDhMin,
    manualAvgDeadheadMin: manAvgDhMin,
    aiAvgDeadheadKm: aiAvgDhKm,
    manualAvgDeadheadKm: manAvgDhKm,
    aiDeadheadCostEur: round2(aiDeadheadCost),
    manualDeadheadCostEur: round2(manualDeadheadCost),
    estimatedDeadheadSavingsEur: estSavings,
  };

  const weekdaySlotHeatmap: FinancialHeatmapCellDto[] = Array.from(heatmapMap.values()).map(
    (c) => {
      const db1 = round2(c.revenueEur - c.variableCostEur);
      const db1PerHour = c.productiveMin > 0 ? round2(db1 / (c.productiveMin / 60)) : null;
      let tier: FinancialHeatmapCellDto['profitabilityTier'] = 'empty';
      if (c.ridesCount > 0) {
        if (db1 < 0) tier = 'negative';
        else if ((db1PerHour ?? 0) >= 55) tier = 'high';
        else if ((db1PerHour ?? 0) >= 30) tier = 'medium';
        else tier = 'low';
      }
      return {
        weekday: c.weekday,
        weekdayLabel: c.weekdayLabel,
        slotKey: c.slotKey,
        slotLabel: c.slotLabel,
        ridesCount: c.ridesCount,
        productiveMin: Math.round(c.productiveMin),
        deadheadMin: Math.round(c.deadheadMin),
        revenueEur: round2(c.revenueEur),
        deadheadCostEur: round2(c.deadheadCostEur),
        contributionMargin1Eur: db1,
        db1PerHourEur: db1PerHour,
        profitabilityTier: tier,
      };
    },
  );

  const timelineFinancials: FinancialTimelinePointDto[] = Array.from(timelineAccMap.values()).map(
    (t) => {
      const rev = round2(t.revenueEur);
      const varC = round2(t.variableCostEur);
      const db1 = round2(rev - varC);
      const db2 = round2(db1 - round2(t.fixedCostEur));
      return {
        bucketKey: t.bucketKey,
        label: t.label,
        revenueEur: rev,
        variableCostEur: varC,
        deadheadCostEur: round2(t.deadheadCostEur),
        contributionMargin1Eur: db1,
        contributionMargin2Eur: db2,
      };
    },
  );

  const sortByDb2Desc = (a: FinancialControllingDimensionRowDto, b: FinancialControllingDimensionRowDto) =>
    b.contributionMargin2Eur - a.contributionMargin2Eur || b.revenueEur - a.revenueEur;

  return {
    configuredProfilesCount:
      (input.settings?.tariffRates.length ?? 0) +
      (input.settings?.vehicleCostProfiles.length ?? 0) +
      (input.settings?.instructorCostProfiles.length ?? 0),
    periodMonths,
    totals: {
      revenueEur: totalRevenue,
      lessonRevenueEur: round2(totalLessonRev),
      examRevenueEur: round2(totalExamRev),
      cancellationFeeRevenueEur: round2(totalCancelFeeRev),
      variableVehicleCostEur: round2(totalVarVehCost),
      trainingKm: round1(totalTrainingKm),
      deadheadKm: round1(totalDeadheadKm),
      deadheadMin: Math.round(totalDeadheadMin),
      idleGapMin: Math.round(totalIdleGapMin),
      productiveMin: Math.round(totalProductiveMin),
      productiveTimeSharePercent:
        totalWorkedMin > 0 ? round1((totalProductiveMin / totalWorkedMin) * 100) : null,
      deadheadVehicleCostEur: round2(totalDeadheadVehCost),
      teachingPersonnelCostEur: round2(totalTeachPersCost),
      idleAndDeadheadPersonnelCostEur: round2(totalIdleDeadheadPersCost),
      deadheadTotalCostEur: round2(totalDeadheadCost),
      contributionMargin1Eur: totalDb1,
      margin1Percent: totalRevenue > 0 ? round1((totalDb1 / totalRevenue) * 100) : null,
      fixedVehicleCostEur: round2(totalFixedVehicleCost),
      fixedPersonnelCostEur: round2(totalFixedPersonnelCost),
      totalFixedCostEur: totalFixedCost,
      contributionMargin2Eur: totalDb2,
      margin2Percent: totalRevenue > 0 ? round1((totalDb2 / totalRevenue) * 100) : null,
    },
    aiVsManualDeadhead,
    byInstructor: Array.from(instAccMap.values()).map(finalizeDimRow).sort(sortByDb2Desc),
    byVehicle: Array.from(vehAccMap.values()).map(finalizeDimRow).sort(sortByDb2Desc),
    byBranch: Array.from(branchAccMap.values()).map(finalizeDimRow).sort(sortByDb2Desc),
    byLicenseClass: Array.from(classAccMap.values()).map(finalizeDimRow).sort(sortByDb2Desc),
    weekdaySlotHeatmap,
    timelineFinancials,
  };
}
