import { getPool, withTransaction } from '../db.js';
import type {
  GermanState,
  SchoolHolidayPeriodDto,
  TrafficCalibrationSuggestionDto,
  TrafficEstimateContextType,
  TrafficEstimateResponseDto,
  TrafficPresetKey,
  TrafficProfileDto,
  TrafficRegime,
  TrafficSegmentBreakdown,
  TrafficTimeWindowDto,
} from '../types.js';
import { addDays, getWeekdayNumber, timeToMinutes } from './dateUtils.js';
import { getEasterSundayIso, getHolidayOnDate } from './holidays.js';

export interface SegmentDurationsSec {
  distanceM: number;
  baseDurationSec: number;
  urbanSec: number;
  ruralSec: number;
  highwaySec: number;
}

export interface HolidayStatusResult {
  isPublicHoliday: boolean;
  isSchoolHoliday: boolean;
  label: string | null;
}

export interface OsrmStepLike {
  distance?: number;
  duration?: number;
  name?: string;
  ref?: string;
  mode?: string;
  intersections?: Array<{
    classes?: string[];
  }>;
}

export interface OsrmRouteLike {
  distance?: number;
  duration?: number;
  legs?: Array<{
    distance?: number;
    duration?: number;
    steps?: OsrmStepLike[];
  }>;
}

const VALID_GERMAN_STATES = new Set<GermanState>([
  'BW',
  'BY',
  'BE',
  'BB',
  'HB',
  'HH',
  'HE',
  'MV',
  'NI',
  'NW',
  'RP',
  'SL',
  'SN',
  'ST',
  'SH',
  'TH',
  'NONE',
]);

export function normalizeFederalStateCode(raw?: string | null): GermanState {
  const cleaned = (raw ?? '')
    .trim()
    .toUpperCase()
    .replace(/^DE[-_]?/, '');
  if (VALID_GERMAN_STATES.has(cleaned as GermanState)) {
    return cleaned as GermanState;
  }
  return 'BY';
}

export function formatFederalStateCode(raw?: string | null): string {
  const code = normalizeFederalStateCode(raw);
  return code === 'NONE' ? 'NONE' : `DE-${code}`;
}

const BUILTIN_STATE_HOLIDAYS: Record<
  string,
  Array<{ name: string; startDate: string; endDate: string }>
> = {
  BY: [
    { name: 'Winterferien', startDate: '2025-03-03', endDate: '2025-03-07' },
    { name: 'Osterferien', startDate: '2025-04-14', endDate: '2025-04-25' },
    { name: 'Pfingstferien', startDate: '2025-06-10', endDate: '2025-06-20' },
    { name: 'Sommerferien', startDate: '2025-08-01', endDate: '2025-09-15' },
    { name: 'Herbstferien', startDate: '2025-11-03', endDate: '2025-11-07' },
    { name: 'Weihnachtsferien', startDate: '2025-12-22', endDate: '2026-01-05' },
    { name: 'Winterferien', startDate: '2026-02-16', endDate: '2026-02-20' },
    { name: 'Osterferien', startDate: '2026-03-30', endDate: '2026-04-10' },
    { name: 'Pfingstferien', startDate: '2026-05-26', endDate: '2026-06-05' },
    { name: 'Sommerferien', startDate: '2026-08-03', endDate: '2026-09-14' },
    { name: 'Herbstferien', startDate: '2026-11-02', endDate: '2026-11-06' },
    { name: 'Weihnachtsferien', startDate: '2026-12-24', endDate: '2027-01-08' },
    { name: 'Winterferien', startDate: '2027-02-08', endDate: '2027-02-12' },
    { name: 'Osterferien', startDate: '2027-03-22', endDate: '2027-04-02' },
    { name: 'Pfingstferien', startDate: '2027-05-18', endDate: '2027-05-28' },
    { name: 'Sommerferien', startDate: '2027-08-02', endDate: '2027-09-13' },
    { name: 'Herbstferien', startDate: '2027-11-02', endDate: '2027-11-05' },
    { name: 'Weihnachtsferien', startDate: '2027-12-24', endDate: '2028-01-07' },
  ],
  BW: [
    { name: 'Osterferien', startDate: '2026-03-30', endDate: '2026-04-11' },
    { name: 'Pfingstferien', startDate: '2026-05-26', endDate: '2026-06-05' },
    { name: 'Sommerferien', startDate: '2026-07-30', endDate: '2026-09-12' },
    { name: 'Herbstferien', startDate: '2026-10-26', endDate: '2026-10-30' },
    { name: 'Weihnachtsferien', startDate: '2026-12-23', endDate: '2027-01-09' },
  ],
  NW: [
    { name: 'Osterferien', startDate: '2026-03-30', endDate: '2026-04-11' },
    { name: 'Pfingstferien', startDate: '2026-05-26', endDate: '2026-05-26' },
    { name: 'Sommerferien', startDate: '2026-07-20', endDate: '2026-09-01' },
    { name: 'Herbstferien', startDate: '2026-10-17', endDate: '2026-10-31' },
    { name: 'Weihnachtsferien', startDate: '2026-12-23', endDate: '2027-01-06' },
  ],
  HE: [
    { name: 'Osterferien', startDate: '2026-03-30', endDate: '2026-04-10' },
    { name: 'Sommerferien', startDate: '2026-06-29', endDate: '2026-08-07' },
    { name: 'Herbstferien', startDate: '2026-10-05', endDate: '2026-10-17' },
    { name: 'Weihnachtsferien', startDate: '2026-12-23', endDate: '2027-01-12' },
  ],
  BE: [
    { name: 'Winterferien', startDate: '2026-02-02', endDate: '2026-02-07' },
    { name: 'Osterferien', startDate: '2026-03-30', endDate: '2026-04-10' },
    { name: 'Sommerferien', startDate: '2026-07-09', endDate: '2026-08-22' },
    { name: 'Herbstferien', startDate: '2026-10-19', endDate: '2026-10-31' },
    { name: 'Weihnachtsferien', startDate: '2026-12-23', endDate: '2027-01-02' },
  ],
  NI: [
    { name: 'Osterferien', startDate: '2026-03-23', endDate: '2026-04-07' },
    { name: 'Sommerferien', startDate: '2026-07-02', endDate: '2026-08-12' },
    { name: 'Herbstferien', startDate: '2026-10-12', endDate: '2026-10-24' },
    { name: 'Weihnachtsferien', startDate: '2026-12-23', endDate: '2027-01-09' },
  ],
  SN: [
    { name: 'Winterferien', startDate: '2026-02-09', endDate: '2026-02-21' },
    { name: 'Osterferien', startDate: '2026-04-03', endDate: '2026-04-10' },
    { name: 'Sommerferien', startDate: '2026-07-04', endDate: '2026-08-14' },
    { name: 'Herbstferien', startDate: '2026-10-12', endDate: '2026-10-24' },
    { name: 'Weihnachtsferien', startDate: '2026-12-23', endDate: '2027-01-02' },
  ],
};

function buildGenericSchoolHolidaysForYear(
  state: GermanState,
  year: number,
): SchoolHolidayPeriodDto[] {
  if (state === 'NONE') return [];
  const easter = getEasterSundayIso(year);
  return [
    {
      federalState: state,
      year,
      name: 'Osterferien',
      startDate: addDays(easter, -6),
      endDate: addDays(easter, 6),
    },
    ...(state === 'BY' || state === 'BW'
      ? [
          {
            federalState: state,
            year,
            name: 'Pfingstferien',
            startDate: addDays(easter, 51),
            endDate: addDays(easter, 62),
          },
        ]
      : []),
    {
      federalState: state,
      year,
      name: 'Sommerferien',
      startDate: state === 'BY' || state === 'BW' ? `${year}-08-01` : `${year}-07-15`,
      endDate: state === 'BY' || state === 'BW' ? `${year}-09-12` : `${year}-08-26`,
    },
    {
      federalState: state,
      year,
      name: 'Herbstferien',
      startDate: `${year}-10-26`,
      endDate: `${year}-11-02`,
    },
    {
      federalState: state,
      year,
      name: 'Weihnachtsferien',
      startDate: `${year}-12-23`,
      endDate: `${year + 1}-01-05`,
    },
  ];
}

export function getBuiltinSchoolHolidaysForState(
  rawState: string | null | undefined,
  years: number[],
): SchoolHolidayPeriodDto[] {
  const state = normalizeFederalStateCode(rawState);
  if (state === 'NONE') return [];
  const rows: SchoolHolidayPeriodDto[] = [];
  const stateSpecific = BUILTIN_STATE_HOLIDAYS[state] ?? [];

  for (const year of years) {
    const specificInYear = stateSpecific.filter(
      (p) =>
        Number(p.startDate.slice(0, 4)) === year || Number(p.endDate.slice(0, 4)) === year,
    );
    if (specificInYear.length > 0) {
      for (const p of specificInYear) {
        rows.push({
          federalState: state,
          year,
          name: p.name,
          startDate: p.startDate,
          endDate: p.endDate,
        });
      }
    } else {
      rows.push(...buildGenericSchoolHolidaysForYear(state, year));
    }
  }

  const dedup = new Map<string, SchoolHolidayPeriodDto>();
  for (const row of rows) {
    dedup.set(`${row.federalState}|${row.name}|${row.startDate}`, row);
  }
  return Array.from(dedup.values()).sort((a, b) => a.startDate.localeCompare(b.startDate));
}

export function resolveDateHolidayStatus(
  isoDate: string,
  rawState: string | null | undefined,
  holidayPeriods?: SchoolHolidayPeriodDto[],
): HolidayStatusResult {
  const state = normalizeFederalStateCode(rawState);
  if (state === 'NONE') {
    return { isPublicHoliday: false, isSchoolHoliday: false, label: null };
  }
  const publicHoliday = getHolidayOnDate(isoDate, state);
  const year = Number(isoDate.slice(0, 4));
  const pool =
    holidayPeriods && holidayPeriods.length > 0
      ? holidayPeriods.filter((p) => normalizeFederalStateCode(p.federalState) === state)
      : getBuiltinSchoolHolidaysForState(
          state,
          Number.isFinite(year) ? [year - 1, year, year + 1] : [new Date().getFullYear()],
        );
  const schoolHoliday =
    pool.find((p) => isoDate >= p.startDate && isoDate <= p.endDate) ?? null;

  return {
    isPublicHoliday: Boolean(publicHoliday),
    isSchoolHoliday: Boolean(schoolHoliday),
    label: publicHoliday?.name ?? schoolHoliday?.name ?? null,
  };
}

export const TRAFFIC_PRESET_LABELS: Record<TrafficPresetKey, string> = {
  neutral: 'Neutral (1.0x OSRM-Standard)',
  rural: 'Ländlicher Raum',
  mid_city: 'Mittelstadt / Ballungsraum',
  metro: 'Großstadt / Metropolregion',
  custom: 'Individuell angepasst',
};

export function buildTrafficPresetProfile(
  presetKey: TrafficPresetKey,
  opts?: {
    schoolId?: string;
    branchId?: string | null;
    federalState?: string | null;
  },
): TrafficProfileDto {
  const schoolId = opts?.schoolId ?? 'default';
  const state = opts?.federalState ?? 'DE-BY';

  if (presetKey === 'neutral') {
    return {
      id: 'preset-neutral',
      schoolId,
      branchId: opts?.branchId ?? null,
      name: TRAFFIC_PRESET_LABELS.neutral,
      presetKey: 'neutral',
      isActive: true,
      federalState: state,
      handoverBufferMin: 0,
      vehicleSwitchBufferMin: 0,
      examSafetyFactor: 1.0,
      examMinExtraMin: 0,
      windows: [],
    };
  }

  const scale =
    presetKey === 'metro'
      ? {
          name: TRAFFIC_PRESET_LABELS.metro,
          handover: 6,
          vehSwitch: 12,
          examFactor: 1.25,
          examExtra: 12,
          schoolUrban: 1.45,
          schoolRural: 1.18,
          schoolHighway: 1.28,
          schoolBuf: 4,
          morningUrban: 1.12,
          noonUrban: 1.32,
          noonRural: 1.14,
          noonHighway: 1.18,
          noonBuf: 3,
          pmTransUrban: 1.20,
          commuteUrban: 1.50,
          commuteRural: 1.22,
          commuteHighway: 1.40,
          commuteBuf: 5,
          satUrban: 1.18,
        }
      : presetKey === 'rural'
        ? {
            name: TRAFFIC_PRESET_LABELS.rural,
            handover: 3,
            vehSwitch: 8,
            examFactor: 1.10,
            examExtra: 8,
            schoolUrban: 1.15,
            schoolRural: 1.06,
            schoolHighway: 1.08,
            schoolBuf: 1,
            morningUrban: 1.00,
            noonUrban: 1.12,
            noonRural: 1.04,
            noonHighway: 1.05,
            noonBuf: 1,
            pmTransUrban: 1.04,
            commuteUrban: 1.18,
            commuteRural: 1.08,
            commuteHighway: 1.10,
            commuteBuf: 2,
            satUrban: 1.02,
          }
        : {
            name: TRAFFIC_PRESET_LABELS.mid_city,
            handover: 5,
            vehSwitch: 10,
            examFactor: 1.15,
            examExtra: 10,
            schoolUrban: 1.30,
            schoolRural: 1.12,
            schoolHighway: 1.18,
            schoolBuf: 3,
            morningUrban: 1.05,
            noonUrban: 1.22,
            noonRural: 1.08,
            noonHighway: 1.12,
            noonBuf: 2,
            pmTransUrban: 1.12,
            commuteUrban: 1.35,
            commuteRural: 1.15,
            commuteHighway: 1.28,
            commuteBuf: 4,
            satUrban: 1.10,
          };

  const windows: TrafficTimeWindowDto[] = [
    {
      id: `${presetKey}-school-am`,
      label: 'Schulverkehr morgens',
      weekdays: [1, 2, 3, 4, 5],
      startTime: '07:00',
      endTime: '08:30',
      urbanFactor: scale.schoolUrban,
      ruralFactor: scale.schoolRural,
      highwayFactor: scale.schoolHighway,
      fixedBufferMin: scale.schoolBuf,
      isSchoolTraffic: true,
      applyDuringSchoolHolidays: false,
      holidayFallbackFactor: 1.05,
      sortOrder: 1,
    },
    {
      id: `${presetKey}-normal-am`,
      label: 'Vormittag / Normalverkehr',
      weekdays: [1, 2, 3, 4, 5],
      startTime: '08:30',
      endTime: '12:00',
      urbanFactor: scale.morningUrban,
      ruralFactor: 1.0,
      highwayFactor: 1.02,
      fixedBufferMin: 0,
      isSchoolTraffic: false,
      applyDuringSchoolHolidays: true,
      holidayFallbackFactor: null,
      sortOrder: 2,
    },
    {
      id: `${presetKey}-school-noon`,
      label: 'Mittags- & Schulschlussverkehr',
      weekdays: [1, 2, 3, 4, 5],
      startTime: '12:00',
      endTime: '14:30',
      urbanFactor: scale.noonUrban,
      ruralFactor: scale.noonRural,
      highwayFactor: scale.noonHighway,
      fixedBufferMin: scale.noonBuf,
      isSchoolTraffic: true,
      applyDuringSchoolHolidays: false,
      holidayFallbackFactor: 1.05,
      sortOrder: 3,
    },
    {
      id: `${presetKey}-pm-transition`,
      label: 'Nachmittag / Übergang',
      weekdays: [1, 2, 3, 4, 5],
      startTime: '14:30',
      endTime: '16:00',
      urbanFactor: scale.pmTransUrban,
      ruralFactor: 1.04,
      highwayFactor: 1.08,
      fixedBufferMin: 0,
      isSchoolTraffic: false,
      applyDuringSchoolHolidays: true,
      holidayFallbackFactor: null,
      sortOrder: 4,
    },
    {
      id: `${presetKey}-commute-pm`,
      label: 'Berufsverkehr / Feierabendspitze',
      weekdays: [1, 2, 3, 4, 5],
      startTime: '16:00',
      endTime: '18:30',
      urbanFactor: scale.commuteUrban,
      ruralFactor: scale.commuteRural,
      highwayFactor: scale.commuteHighway,
      fixedBufferMin: scale.commuteBuf,
      isSchoolTraffic: false,
      applyDuringSchoolHolidays: true,
      holidayFallbackFactor: null,
      sortOrder: 5,
    },
    {
      id: `${presetKey}-night`,
      label: 'Abend / Nacht (Beleuchtungsfahrten)',
      weekdays: [1, 2, 3, 4, 5, 6, 7],
      startTime: '18:30',
      endTime: '07:00',
      urbanFactor: 0.95,
      ruralFactor: 0.95,
      highwayFactor: 0.95,
      fixedBufferMin: 0,
      isSchoolTraffic: false,
      applyDuringSchoolHolidays: true,
      holidayFallbackFactor: null,
      sortOrder: 6,
    },
    {
      id: `${presetKey}-weekend-sat`,
      label: 'Wochenende (Samstag)',
      weekdays: [6],
      startTime: '07:00',
      endTime: '18:30',
      urbanFactor: scale.satUrban,
      ruralFactor: 1.02,
      highwayFactor: 1.02,
      fixedBufferMin: 0,
      isSchoolTraffic: false,
      applyDuringSchoolHolidays: true,
      holidayFallbackFactor: null,
      sortOrder: 7,
    },
    {
      id: `${presetKey}-weekend-sun`,
      label: 'Wochenende (Sonntag)',
      weekdays: [7],
      startTime: '07:00',
      endTime: '18:30',
      urbanFactor: 0.92,
      ruralFactor: 0.94,
      highwayFactor: 0.94,
      fixedBufferMin: 0,
      isSchoolTraffic: false,
      applyDuringSchoolHolidays: true,
      holidayFallbackFactor: null,
      sortOrder: 8,
    },
  ];

  return {
    id: `preset-${presetKey}`,
    schoolId,
    branchId: opts?.branchId ?? null,
    name: scale.name,
    presetKey: presetKey === 'custom' ? 'custom' : presetKey,
    isActive: true,
    federalState: state,
    handoverBufferMin: scale.handover,
    vehicleSwitchBufferMin: scale.vehSwitch,
    examSafetyFactor: scale.examFactor,
    examMinExtraMin: scale.examExtra,
    windows,
  };
}

export function inferSegmentsFromDistanceDuration(
  distanceM: number,
  baseDurationSec: number,
): SegmentDurationsSec {
  const safeDist = Math.max(0, Math.round(distanceM));
  const safeSec = Math.max(0, Math.round(baseDurationSec));
  if (safeDist === 0 || safeSec === 0) {
    return {
      distanceM: safeDist,
      baseDurationSec: safeSec,
      urbanSec: safeSec,
      ruralSec: 0,
      highwaySec: 0,
    };
  }
  const avgKmh = (safeDist / 1000) / (safeSec / 3600);
  if (avgKmh >= 75 || safeDist >= 25_000) {
    const urbanSec = Math.round(safeSec * 0.15);
    const highwaySec = Math.round(safeSec * 0.6);
    const ruralSec = Math.max(0, safeSec - urbanSec - highwaySec);
    return { distanceM: safeDist, baseDurationSec: safeSec, urbanSec, ruralSec, highwaySec };
  }
  if (avgKmh >= 42 || safeDist >= 8_000) {
    const urbanSec = Math.round(safeSec * 0.35);
    const highwaySec = avgKmh >= 58 ? Math.round(safeSec * 0.25) : 0;
    const ruralSec = Math.max(0, safeSec - urbanSec - highwaySec);
    return { distanceM: safeDist, baseDurationSec: safeSec, urbanSec, ruralSec, highwaySec };
  }
  return {
    distanceM: safeDist,
    baseDurationSec: safeSec,
    urbanSec: safeSec,
    ruralSec: 0,
    highwaySec: 0,
  };
}

/**
 * Classifies OSRM route steps into urban, rural, and highway durations.
 */
export function parseOsrmRouteStepsToSegments(route: OsrmRouteLike): SegmentDurationsSec {
  const totalDist = Math.max(0, Math.round(Number(route.distance ?? 0)));
  const totalDur = Math.max(0, Math.round(Number(route.duration ?? 0)));
  const legs = Array.isArray(route.legs) ? route.legs : [];

  let urbanSec = 0;
  let ruralSec = 0;
  let highwaySec = 0;
  let parsedSteps = 0;

  for (const leg of legs) {
    for (const step of leg.steps ?? []) {
      const dist = Number(step.distance ?? 0);
      const dur = Number(step.duration ?? 0);
      if (!Number.isFinite(dur) || dur <= 0) continue;
      parsedSteps += 1;

      const speedKmh = dur > 0 ? (dist / 1000) / (dur / 3600) : 0;
      const classes = new Set(
        (step.intersections ?? []).flatMap((i) => i.classes ?? []).map((c) => c.toLowerCase()),
      );
      const refClean = (step.ref ?? '').trim();
      const isAutobahnRef = /^A\s*\d+/i.test(refClean);

      if (
        classes.has('motorway') ||
        classes.has('trunk') ||
        speedKmh > 85 ||
        (isAutobahnRef && speedKmh >= 65)
      ) {
        highwaySec += dur;
      } else if (speedKmh >= 42) {
        ruralSec += dur;
      } else {
        urbanSec += dur;
      }
    }
  }

  if (parsedSteps === 0) {
    return inferSegmentsFromDistanceDuration(totalDist, totalDur);
  }

  const roundedUrban = Math.round(urbanSec);
  const roundedRural = Math.round(ruralSec);
  const roundedHighway = Math.round(highwaySec);
  const sumSeg = roundedUrban + roundedRural + roundedHighway;
  const effectiveTotal = totalDur > 0 ? totalDur : sumSeg;

  return {
    distanceM: totalDist,
    baseDurationSec: effectiveTotal,
    urbanSec: roundedUrban,
    ruralSec: roundedRural,
    highwaySec: roundedHighway,
  };
}

function toSegmentBreakdown(seg: SegmentDurationsSec): TrafficSegmentBreakdown {
  const total = seg.urbanSec + seg.ruralSec + seg.highwaySec;
  if (total <= 0) {
    return {
      urbanSec: 0,
      ruralSec: 0,
      highwaySec: 0,
      urbanPct: 100,
      ruralPct: 0,
      highwayPct: 0,
    };
  }
  const urbanPct = Math.round((seg.urbanSec / total) * 100);
  const highwayPct = Math.round((seg.highwaySec / total) * 100);
  const ruralPct = Math.max(0, 100 - urbanPct - highwayPct);
  return {
    urbanSec: seg.urbanSec,
    ruralSec: seg.ruralSec,
    highwaySec: seg.highwaySec,
    urbanPct,
    ruralPct,
    highwayPct,
  };
}

function parseWindowClockMinutes(timeStr: string): number {
  const clean = timeStr.trim().slice(0, 5);
  if (clean === '24:00') return 1440;
  return timeToMinutes(clean);
}

function matchesWindowAtMoment(
  win: TrafficTimeWindowDto,
  weekday1to7: number,
  minuteOfDay: number,
): boolean {
  const startMin = parseWindowClockMinutes(win.startTime);
  const endMin = parseWindowClockMinutes(win.endTime);
  const prevWeekday = weekday1to7 === 1 ? 7 : weekday1to7 - 1;

  if (startMin === endMin) {
    return win.weekdays.includes(weekday1to7);
  }
  if (startMin < endMin) {
    return win.weekdays.includes(weekday1to7) && minuteOfDay >= startMin && minuteOfDay < endMin;
  }
  if (minuteOfDay >= startMin && win.weekdays.includes(weekday1to7)) {
    return true;
  }
  if (minuteOfDay < endMin && win.weekdays.includes(prevWeekday)) {
    return true;
  }
  return false;
}

export function resolveWindowForMoment(params: {
  profile: TrafficProfileDto;
  isoDate: string;
  minuteOfDay: number;
  holidayPeriods?: SchoolHolidayPeriodDto[];
}): {
  window: TrafficTimeWindowDto | null;
  urbanFactor: number;
  ruralFactor: number;
  highwayFactor: number;
  fixedBufferMin: number;
  label: string;
  regime: TrafficRegime;
  holidayStatus: HolidayStatusResult;
} {
  const { profile, isoDate, minuteOfDay, holidayPeriods } = params;
  const holidayStatus = resolveDateHolidayStatus(isoDate, profile.federalState, holidayPeriods);
  const isHoliday = holidayStatus.isPublicHoliday || holidayStatus.isSchoolHoliday;
  const weekday = getWeekdayNumber(isoDate);

  if (!profile.isActive || profile.presetKey === 'neutral' || profile.windows.length === 0) {
    return {
      window: null,
      urbanFactor: 1.0,
      ruralFactor: 1.0,
      highwayFactor: 1.0,
      fixedBufferMin: 0,
      label: isHoliday && holidayStatus.label ? `Neutral (${holidayStatus.label})` : 'Neutral (1.0x)',
      regime: 'NEUTRAL',
      holidayStatus,
    };
  }

  const ordered = [...profile.windows].sort((a, b) => a.sortOrder - b.sortOrder);
  const matched = ordered.find((w) => matchesWindowAtMoment(w, weekday, minuteOfDay)) ?? null;
  if (!matched) {
    return {
      window: null,
      urbanFactor: 1.0,
      ruralFactor: 1.0,
      highwayFactor: 1.0,
      fixedBufferMin: 0,
      label: isHoliday && holidayStatus.label ? `Standard (${holidayStatus.label})` : 'Standardverkehr',
      regime: weekday >= 6 ? 'WEEKEND' : 'OFF_PEAK',
      holidayStatus,
    };
  }

  if (isHoliday && matched.isSchoolTraffic && !matched.applyDuringSchoolHolidays) {
    const fallback = matched.holidayFallbackFactor ?? 1.0;
    return {
      window: matched,
      urbanFactor: fallback,
      ruralFactor: Math.min(fallback, matched.ruralFactor),
      highwayFactor: Math.min(fallback, matched.highwayFactor),
      fixedBufferMin: 0,
      label: holidayStatus.label
        ? `${matched.label} (Ferien/Feiertag: ${holidayStatus.label})`
        : `${matched.label} (Ferien-Profil)`,
      regime: 'HOLIDAY_REDUCED',
      holidayStatus,
    };
  }

  if (holidayStatus.isPublicHoliday) {
    const capFactor = (val: number) => (val > 1 ? Math.min(val, 1.05) : val);
    return {
      window: matched,
      urbanFactor: capFactor(matched.urbanFactor),
      ruralFactor: capFactor(matched.ruralFactor),
      highwayFactor: capFactor(matched.highwayFactor),
      fixedBufferMin: 0,
      label: `${matched.label} (Feiertag: ${holidayStatus.label ?? 'Feiertag'})`,
      regime: 'HOLIDAY_REDUCED',
      holidayStatus,
    };
  }

  const regime: TrafficRegime =
    weekday >= 6
      ? 'WEEKEND'
      : matched.isSchoolTraffic && matched.urbanFactor >= 1.15
        ? 'PEAK_SCHOOL'
        : matched.urbanFactor >= 1.25 || matched.highwayFactor >= 1.2
          ? 'PEAK_COMMUTE'
          : 'OFF_PEAK';

  return {
    window: matched,
    urbanFactor: matched.urbanFactor,
    ruralFactor: matched.ruralFactor,
    highwayFactor: matched.highwayFactor,
    fixedBufferMin: matched.fixedBufferMin,
    label: matched.label,
    regime,
    holidayStatus,
  };
}

export interface CalculateRealisticTravelInput {
  segments: SegmentDurationsSec;
  profile: TrafficProfileDto | null | undefined;
  departureDate: string;
  departureTime: string;
  contextType?: TrafficEstimateContextType;
  bookedDurationMin?: number;
  isVehicleSwitch?: boolean;
  isBuddyHandover?: boolean;
  includeHandoverBuffer?: boolean;
  holidayPeriods?: SchoolHolidayPeriodDto[];
  routingSource?: 'osrm_cached' | 'osrm_live' | 'heuristic';
}

export function calculateRealisticTravelTime(
  input: CalculateRealisticTravelInput,
): TrafficEstimateResponseDto {
  const { segments } = input;
  const distM = Math.max(0, Math.round(segments.distanceM));
  const km = Math.round((distM / 1000) * 10) / 10;
  const baseSec = Math.max(0, Math.round(segments.baseDurationSec));
  const baseMin = distM < 80 ? 0 : Math.max(1, Math.round(baseSec / 60));
  const breakdown = toSegmentBreakdown(segments);

  const effectiveProfile = input.profile ?? buildTrafficPresetProfile('neutral');

  const baseMoment = resolveWindowForMoment({
    profile: effectiveProfile,
    isoDate: input.departureDate,
    minuteOfDay: timeToMinutes(input.departureTime),
    holidayPeriods: input.holidayPeriods,
  });

  if (distM < 80 || baseSec === 0) {
    return {
      distanceM: distM,
      km: 0,
      baseMin: 0,
      driveWithTrafficMin: 0,
      trafficDelayMin: 0,
      fixedBufferMin: 0,
      handoverBufferMin: 0,
      vehicleSwitchBufferMin: 0,
      examSafetyMin: 0,
      bufferMin: 0,
      realTotalMin: 0,
      appliedWindowLabel: baseMoment.label,
      trafficRegime: baseMoment.regime,
      segmentBreakdown: breakdown,
      holidayStatus: baseMoment.holidayStatus,
      specialRideWarning: null,
      routingSource: input.routingSource ?? 'heuristic',
    };
  }

  const segTotalSec = segments.urbanSec + segments.ruralSec + segments.highwaySec;
  const urbanShare = segTotalSec > 0 ? segments.urbanSec / segTotalSec : 1;
  const ruralShare = segTotalSec > 0 ? segments.ruralSec / segTotalSec : 0;
  const highwayShare = segTotalSec > 0 ? segments.highwaySec / segTotalSec : 0;

  let weightedDurationSec = 0;
  let maxFixedBuffer = 0;
  let primaryLabel = baseMoment.label;
  let primaryRegime: TrafficRegime = baseMoment.regime;
  const seenLabels = new Set<string>();

  const sliceSec = 60;
  const fullSlices = Math.floor(baseSec / sliceSec);
  const remainderSec = baseSec - fullSlices * sliceSec;
  const startTotalMin = timeToMinutes(input.departureTime);
  let wallOffsetMin = 0;

  const stepWeights: number[] = [];
  for (let i = 0; i < fullSlices; i += 1) stepWeights.push(sliceSec);
  if (remainderSec > 0) stepWeights.push(remainderSec);
  if (stepWeights.length === 0) stepWeights.push(baseSec);

  for (const stepSec of stepWeights) {
    const absMin = startTotalMin + wallOffsetMin;
    const dayShift = Math.floor(absMin / 1440);
    const minuteInDay = ((Math.floor(absMin) % 1440) + 1440) % 1440;
    const stepDate =
      dayShift === 0 ? input.departureDate : addDays(input.departureDate, dayShift);

    const moment = resolveWindowForMoment({
      profile: effectiveProfile,
      isoDate: stepDate,
      minuteOfDay: minuteInDay,
      holidayPeriods: input.holidayPeriods,
    });

    const combinedFactor =
      urbanShare * moment.urbanFactor +
      ruralShare * moment.ruralFactor +
      highwayShare * moment.highwayFactor;

    weightedDurationSec += stepSec * combinedFactor;
    if (moment.fixedBufferMin > maxFixedBuffer) {
      maxFixedBuffer = moment.fixedBufferMin;
    }
    seenLabels.add(moment.label);
    if (
      moment.regime === 'PEAK_COMMUTE' ||
      (moment.regime === 'PEAK_SCHOOL' && primaryRegime !== 'PEAK_COMMUTE')
    ) {
      primaryRegime = moment.regime;
      primaryLabel = moment.label;
    }

    wallOffsetMin += (stepSec / 60) * combinedFactor;
  }

  const driveWithTrafficMin = Math.max(1, Math.round(weightedDurationSec / 60));
  const trafficDelayMin = Math.max(0, driveWithTrafficMin - baseMin);

  const isNeutral = !effectiveProfile.isActive || effectiveProfile.presetKey === 'neutral';
  const handoverBufferMin =
    !isNeutral && input.includeHandoverBuffer && !input.isBuddyHandover
      ? Math.max(0, effectiveProfile.handoverBufferMin)
      : 0;
  const vehicleSwitchBufferMin =
    !isNeutral && input.isVehicleSwitch
      ? Math.max(0, effectiveProfile.vehicleSwitchBufferMin)
      : 0;
  const examSafetyMin =
    !isNeutral && input.contextType === 'exam'
      ? Math.max(
          Math.max(0, effectiveProfile.examMinExtraMin),
          Math.ceil(driveWithTrafficMin * Math.max(0, effectiveProfile.examSafetyFactor - 1)),
        )
      : 0;

  const fixedBufferMin = !isNeutral ? maxFixedBuffer : 0;
  const bufferMin = fixedBufferMin + handoverBufferMin + vehicleSwitchBufferMin + examSafetyMin;
  const realTotalMin = driveWithTrafficMin + bufferMin;

  let specialRideWarning: string | null = null;
  if (
    !isNeutral &&
    (input.contextType === 'highway' || input.contextType === 'overland') &&
    (primaryRegime === 'PEAK_COMMUTE' || primaryRegime === 'PEAK_SCHOOL')
  ) {
    const booked = input.bookedDurationMin ?? 45;
    const approachOverhead = driveWithTrafficMin + fixedBufferMin;
    const netTargetMin = booked - approachOverhead;
    if (booked <= 45 || netTargetMin < 25) {
      const catText = input.contextType === 'highway' ? 'Autobahn' : 'Überland';
      specialRideWarning = `Stoßzeit (${primaryLabel}): Mit ca. ${approachOverhead} Min. An-/Rückfahrts- & Staupuffer verbleiben bei ${booked} Min. Termindauer nur ca. ${Math.max(0, netTargetMin)} Min. Netto-${catText}zeit (Doppelstunde empfohlen).`;
    }
  }

  const appliedWindowLabel =
    seenLabels.size > 1 ? Array.from(seenLabels).join(' → ') : primaryLabel;

  return {
    distanceM: distM,
    km,
    baseMin,
    driveWithTrafficMin,
    trafficDelayMin,
    fixedBufferMin,
    handoverBufferMin,
    vehicleSwitchBufferMin,
    examSafetyMin,
    bufferMin,
    realTotalMin,
    appliedWindowLabel,
    trafficRegime: primaryRegime,
    segmentBreakdown: breakdown,
    holidayStatus: baseMoment.holidayStatus,
    specialRideWarning,
    routingSource: input.routingSource ?? 'heuristic',
  };
}

export type TransitionTrafficLight = 'green' | 'yellow' | 'red';

export function evaluateTransitionTrafficLight(params: {
  gapMin: number;
  realDriveMin: number;
  extraBufferMin: number;
  isBuddyHandover?: boolean;
}): { light: TransitionTrafficLight; slackMin: number; requiredMin: number } {
  if (params.isBuddyHandover) {
    return { light: 'green', slackMin: params.gapMin, requiredMin: 0 };
  }
  const requiredMin = Math.max(0, params.realDriveMin + params.extraBufferMin);
  const slackMin = params.gapMin - requiredMin;
  const light: TransitionTrafficLight =
    slackMin >= 5 ? 'green' : slackMin >= 0 ? 'yellow' : 'red';
  return { light, slackMin, requiredMin };
}

function rowToTrafficWindowDto(r: Record<string, unknown>): TrafficTimeWindowDto {
  const weekdaysRaw = Array.isArray(r.weekdays) ? r.weekdays : [1, 2, 3, 4, 5];
  return {
    id: String(r.id),
    label: String(r.label ?? 'Zeitfenster'),
    weekdays: weekdaysRaw
      .map((n) => Number(n))
      .filter((n) => Number.isInteger(n) && n >= 1 && n <= 7),
    startTime: String(r.start_time ?? '07:00').slice(0, 5),
    endTime: String(r.end_time ?? '08:30').slice(0, 5),
    urbanFactor: Number(r.urban_factor ?? 1.0),
    ruralFactor: Number(r.rural_factor ?? 1.0),
    highwayFactor: Number(r.highway_factor ?? 1.0),
    fixedBufferMin: Number(r.fixed_buffer_min ?? 0),
    isSchoolTraffic: Boolean(r.is_school_traffic),
    applyDuringSchoolHolidays: Boolean(r.apply_during_school_holidays),
    holidayFallbackFactor:
      r.holiday_fallback_factor != null ? Number(r.holiday_fallback_factor) : null,
    sortOrder: Number(r.sort_order ?? 0),
  };
}

export async function loadSchoolTrafficProfile(
  schoolId: string,
  options?: {
    branchId?: string | null;
    fallbackFederalState?: string | null;
    db?: { query: (sql: string, params?: unknown[]) => Promise<{ rows: Record<string, unknown>[] }> };
  },
): Promise<TrafficProfileDto> {
  const db = options?.db ?? getPool();
  const fallbackState = formatFederalStateCode(options?.fallbackFederalState ?? 'BY');

  try {
    const res = await db.query(
      `SELECT id, school_id, branch_id, name, preset_key, is_active, federal_state,
              handover_buffer_min, vehicle_switch_buffer_min, exam_safety_factor,
              exam_min_extra_min, updated_at
         FROM traffic_profiles
        WHERE school_id = $1
          AND ($2::uuid IS NULL OR branch_id = $2 OR branch_id IS NULL)
        ORDER BY CASE WHEN branch_id IS NOT NULL THEN 0 ELSE 1 END, updated_at DESC
        LIMIT 1`,
      [schoolId, options?.branchId ?? null],
    );

    const row = res.rows[0];
    if (!row) {
      return buildTrafficPresetProfile('mid_city', {
        schoolId,
        branchId: options?.branchId ?? null,
        federalState: fallbackState,
      });
    }

    const winRes = await db.query(
      `SELECT id, label, weekdays, start_time::text, end_time::text,
              urban_factor, rural_factor, highway_factor, fixed_buffer_min,
              is_school_traffic, apply_during_school_holidays,
              holiday_fallback_factor, sort_order
         FROM traffic_time_windows
        WHERE profile_id = $1
        ORDER BY sort_order ASC, label ASC`,
      [String(row.id)],
    );

    const presetRaw = String(row.preset_key ?? 'mid_city') as TrafficPresetKey;
    return {
      id: String(row.id),
      schoolId: String(row.school_id),
      branchId: row.branch_id ? String(row.branch_id) : null,
      name: String(row.name ?? TRAFFIC_PRESET_LABELS.mid_city),
      presetKey: presetRaw,
      isActive: row.is_active !== false,
      federalState: row.federal_state ? String(row.federal_state) : fallbackState,
      handoverBufferMin: Number(row.handover_buffer_min ?? 5),
      vehicleSwitchBufferMin: Number(row.vehicle_switch_buffer_min ?? 10),
      examSafetyFactor: Number(row.exam_safety_factor ?? 1.15),
      examMinExtraMin: Number(row.exam_min_extra_min ?? 10),
      windows: winRes.rows.map(rowToTrafficWindowDto),
      updatedAt: row.updated_at ? new Date(String(row.updated_at)).toISOString() : undefined,
    };
  } catch {
    return buildTrafficPresetProfile('mid_city', {
      schoolId,
      branchId: options?.branchId ?? null,
      federalState: fallbackState,
    });
  }
}

export async function loadSchoolHolidayPeriods(
  federalStateRaw: string | null | undefined,
  years: number[],
  options?: {
    db?: { query: (sql: string, params?: unknown[]) => Promise<{ rows: Record<string, unknown>[] }> };
  },
): Promise<SchoolHolidayPeriodDto[]> {
  const state = normalizeFederalStateCode(federalStateRaw);
  const builtin = getBuiltinSchoolHolidaysForState(state, years);
  if (state === 'NONE') return [];

  try {
    const db = options?.db ?? getPool();
    const res = await db.query(
      `SELECT federal_state, year, name,
              to_char(start_date, 'YYYY-MM-DD') AS start_date,
              to_char(end_date, 'YYYY-MM-DD') AS end_date
         FROM school_holiday_periods
        WHERE (federal_state = $1 OR federal_state = $2)
          AND year = ANY($3::smallint[])
        ORDER BY start_date ASC`,
      [state, `DE-${state}`, years],
    );
    if (res.rows.length === 0) return builtin;

    const merged = new Map<string, SchoolHolidayPeriodDto>();
    for (const b of builtin) {
      merged.set(`${b.name}|${b.startDate}`, b);
    }
    for (const r of res.rows) {
      const dto: SchoolHolidayPeriodDto = {
        federalState: normalizeFederalStateCode(String(r.federal_state)),
        year: Number(r.year),
        name: String(r.name),
        startDate: String(r.start_date),
        endDate: String(r.end_date),
      };
      merged.set(`${dto.name}|${dto.startDate}`, dto);
    }
    return Array.from(merged.values()).sort((a, b) => a.startDate.localeCompare(b.startDate));
  } catch {
    return builtin;
  }
}

export async function saveSchoolTrafficProfile(params: {
  schoolId: string;
  branchId?: string | null;
  name: string;
  presetKey: TrafficPresetKey;
  isActive: boolean;
  federalState: string | null;
  handoverBufferMin: number;
  vehicleSwitchBufferMin: number;
  examSafetyFactor: number;
  examMinExtraMin: number;
  windows: Array<Omit<TrafficTimeWindowDto, 'id'> & { id?: string }>;
}): Promise<TrafficProfileDto> {
  const cleanState = params.federalState ? formatFederalStateCode(params.federalState) : null;
  const profileId = await withTransaction(async (client) => {
    const existingRes = await client.query<{ id: string }>(
      params.branchId
        ? `SELECT id FROM traffic_profiles WHERE school_id = $1 AND branch_id = $2 LIMIT 1`
        : `SELECT id FROM traffic_profiles WHERE school_id = $1 AND branch_id IS NULL LIMIT 1`,
      params.branchId ? [params.schoolId, params.branchId] : [params.schoolId],
    );

    let pid: string;
    if (existingRes.rows[0]?.id) {
      pid = existingRes.rows[0].id;
      await client.query(
        `UPDATE traffic_profiles
            SET name = $1,
                preset_key = $2,
                is_active = $3,
                federal_state = $4,
                handover_buffer_min = $5,
                vehicle_switch_buffer_min = $6,
                exam_safety_factor = $7,
                exam_min_extra_min = $8,
                updated_at = NOW()
          WHERE id = $9`,
        [
          params.name.trim(),
          params.presetKey,
          params.isActive,
          cleanState,
          params.handoverBufferMin,
          params.vehicleSwitchBufferMin,
          params.examSafetyFactor,
          params.examMinExtraMin,
          pid,
        ],
      );
      await client.query(`DELETE FROM traffic_time_windows WHERE profile_id = $1`, [pid]);
    } else {
      const insRes = await client.query<{ id: string }>(
        `INSERT INTO traffic_profiles (
           school_id, branch_id, name, preset_key, is_active, federal_state,
           handover_buffer_min, vehicle_switch_buffer_min, exam_safety_factor, exam_min_extra_min
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
         RETURNING id`,
        [
          params.schoolId,
          params.branchId ?? null,
          params.name.trim(),
          params.presetKey,
          params.isActive,
          cleanState,
          params.handoverBufferMin,
          params.vehicleSwitchBufferMin,
          params.examSafetyFactor,
          params.examMinExtraMin,
        ],
      );
      pid = insRes.rows[0].id;
    }

    for (let idx = 0; idx < params.windows.length; idx += 1) {
      const w = params.windows[idx];
      await client.query(
        `INSERT INTO traffic_time_windows (
           profile_id, label, weekdays, start_time, end_time,
           urban_factor, rural_factor, highway_factor, fixed_buffer_min,
           is_school_traffic, apply_during_school_holidays, holiday_fallback_factor, sort_order
         ) VALUES ($1, $2, $3::smallint[], $4::time, $5::time, $6, $7, $8, $9, $10, $11, $12, $13)`,
        [
          pid,
          w.label.trim().slice(0, 80),
          w.weekdays,
          w.startTime.slice(0, 5),
          w.endTime.slice(0, 5),
          w.urbanFactor,
          w.ruralFactor,
          w.highwayFactor,
          w.fixedBufferMin,
          w.isSchoolTraffic,
          w.applyDuringSchoolHolidays,
          w.holidayFallbackFactor,
          w.sortOrder ?? idx + 1,
        ],
      );
    }

    // Seed built-in holiday windows into local DB cache best-effort
    const normState = normalizeFederalStateCode(cleanState);
    if (normState !== 'NONE') {
      const curYear = new Date().getFullYear();
      const holidays = getBuiltinSchoolHolidaysForState(normState, [curYear, curYear + 1]);
      for (const h of holidays) {
        await client
          .query(
            `INSERT INTO school_holiday_periods (federal_state, year, name, start_date, end_date, source)
             VALUES ($1, $2, $3, $4::date, $5::date, 'builtin')
             ON CONFLICT (federal_state, year, name, start_date) DO NOTHING`,
            [normState, h.year, h.name, h.startDate, h.endDate],
          )
          .catch(() => {});
      }
    }

    return pid;
  });

  const saved = await loadSchoolTrafficProfile(params.schoolId, {
    branchId: params.branchId ?? null,
    fallbackFederalState: cleanState,
  });
  return { ...saved, id: profileId || saved.id };
}

export async function recordTrafficDelayFeedback(params: {
  schoolId: string;
  instructorId: string;
  lessonId: string;
  lessonDate: string;
  departureTime: string;
  dominantSegment: 'urban' | 'rural' | 'highway';
  plannedTransferMin: number;
  reportedExtraMin: number;
  windowLabel?: string | null;
  note?: string | null;
}): Promise<{ id: string }> {
  const weekday = getWeekdayNumber(params.lessonDate);
  const hour = Math.max(0, Math.min(23, Math.floor(timeToMinutes(params.departureTime) / 60)));

  const res = await getPool().query<{ id: string }>(
    `INSERT INTO traffic_delay_feedback (
       school_id, instructor_id, lesson_id, lesson_date, weekday, departure_hour,
       dominant_segment, planned_transfer_min, reported_extra_min, window_label, note
     ) VALUES ($1, $2, $3, $4::date, $5, $6, $7, $8, $9, $10, $11)
     RETURNING id`,
    [
      params.schoolId,
      params.instructorId,
      params.lessonId,
      params.lessonDate,
      weekday,
      hour,
      params.dominantSegment,
      Math.max(0, Math.round(params.plannedTransferMin)),
      Math.max(1, Math.min(60, Math.round(params.reportedExtraMin))),
      params.windowLabel?.trim().slice(0, 80) || null,
      params.note?.trim().slice(0, 250) || null,
    ],
  );
  return { id: res.rows[0].id };
}

export async function computeTrafficCalibrationSuggestions(
  schoolId: string,
  profile: TrafficProfileDto,
  options?: {
    db?: { query: (sql: string, params?: unknown[]) => Promise<{ rows: Record<string, unknown>[] }> };
  },
): Promise<TrafficCalibrationSuggestionDto[]> {
  try {
    const db = options?.db ?? getPool();
    const res = await db.query(
      `SELECT weekday, departure_hour, dominant_segment,
              COALESCE(window_label, 'Standardverkehr') AS window_label,
              COUNT(*)::int AS sample_count,
              ROUND(AVG(reported_extra_min), 1)::float AS avg_extra_min,
              ROUND(AVG(GREATEST(planned_transfer_min, 10)), 1)::float AS avg_planned_min
         FROM traffic_delay_feedback
        WHERE school_id = $1
          AND applied_to_profile_at IS NULL
          AND created_at >= NOW() - INTERVAL '90 days'
        GROUP BY weekday, departure_hour, dominant_segment, COALESCE(window_label, 'Standardverkehr')
        HAVING COUNT(*) >= 2 AND AVG(reported_extra_min) >= 5
        ORDER BY COUNT(*) DESC, AVG(reported_extra_min) DESC
        LIMIT 8`,
      [schoolId],
    );

    const suggestions: TrafficCalibrationSuggestionDto[] = [];
    for (const r of res.rows) {
      const weekday = Number(r.weekday);
      const hour = Number(r.departure_hour);
      const seg =
        String(r.dominant_segment) === 'highway'
          ? 'highway'
          : String(r.dominant_segment) === 'rural'
            ? 'rural'
            : 'urban';
      const windowLabel = String(r.window_label ?? 'Standardverkehr');
      const sampleCount = Number(r.sample_count ?? 0);
      const avgExtraMin = Number(r.avg_extra_min ?? 0);
      const avgPlannedMin = Math.max(10, Number(r.avg_planned_min ?? 15));

      const matchedWin =
        profile.windows.find(
          (w) =>
            w.label === windowLabel ||
            matchesWindowAtMoment(w, weekday, hour * 60 + 15),
        ) ?? null;

      const currentFactor = matchedWin
        ? seg === 'highway'
          ? matchedWin.highwayFactor
          : seg === 'rural'
            ? matchedWin.ruralFactor
            : matchedWin.urbanFactor
        : 1.0;

      const deltaRatio = Math.min(0.35, Math.max(0.05, avgExtraMin / avgPlannedMin / 2));
      const suggestedFactor = Math.min(
        2.2,
        Math.round((currentFactor + deltaRatio) * 20) / 20,
      );

      if (suggestedFactor > currentFactor) {
        const weekdayNames = ['', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'];
        suggestions.push({
          id: `${matchedWin?.id ?? 'win'}:${weekday}:${hour}:${seg}`,
          windowId: matchedWin?.id ?? null,
          windowLabel: matchedWin?.label ?? windowLabel,
          weekday,
          departureHour: hour,
          dominantSegment: seg,
          sampleCount,
          avgExtraMin,
          currentFactor,
          suggestedFactor,
          reason: `${sampleCount} Meldungen (${weekdayNames[weekday] ?? ''} ca. ${String(hour).padStart(2, '0')}:00 Uhr) mit Ø +${avgExtraMin} Min. Verspätung (${seg}).`,
        });
      }
    }
    return suggestions;
  } catch {
    return [];
  }
}

export async function applyTrafficCalibrationSuggestion(params: {
  schoolId: string;
  windowId: string | null;
  windowLabel: string;
  weekday: number;
  departureHour: number;
  dominantSegment: 'urban' | 'rural' | 'highway';
  suggestedFactor: number;
}): Promise<TrafficProfileDto> {
  const safeFactor = Math.min(2.2, Math.max(0.8, Math.round(params.suggestedFactor * 100) / 100));
  const current = await loadSchoolTrafficProfile(params.schoolId);

  const updatedWindows = current.windows.map((w) => {
    const isTarget = params.windowId ? w.id === params.windowId : w.label === params.windowLabel;
    if (!isTarget) return w;
    return {
      ...w,
      urbanFactor: params.dominantSegment === 'urban' ? safeFactor : w.urbanFactor,
      ruralFactor: params.dominantSegment === 'rural' ? safeFactor : w.ruralFactor,
      highwayFactor: params.dominantSegment === 'highway' ? safeFactor : w.highwayFactor,
    };
  });

  const saved = await saveSchoolTrafficProfile({
    schoolId: params.schoolId,
    branchId: current.branchId ?? null,
    name: current.name,
    presetKey: 'custom',
    isActive: true,
    federalState: current.federalState,
    handoverBufferMin: current.handoverBufferMin,
    vehicleSwitchBufferMin: current.vehicleSwitchBufferMin,
    examSafetyFactor: current.examSafetyFactor,
    examMinExtraMin: current.examMinExtraMin,
    windows: updatedWindows,
  });

  await getPool()
    .query(
      `UPDATE traffic_delay_feedback
          SET applied_to_profile_at = NOW()
        WHERE school_id = $1
          AND applied_to_profile_at IS NULL
          AND weekday = $2
          AND departure_hour = $3
          AND dominant_segment = $4`,
      [params.schoolId, params.weekday, params.departureHour, params.dominantSegment],
    )
    .catch(() => {});

  return saved;
}
