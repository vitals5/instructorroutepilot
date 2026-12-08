import type {
  BranchDto,
  DarknessWindowDto,
  DrivingSchoolDto,
  NightRideRuleMode,
  RideCategory,
} from '../types.js';
import {
  formatDateDe,
  getDatesInRange,
  getWeekday,
  minutesToTime,
  timeToMinutes,
  WEEKDAY_LABELS_LONG,
} from './dateUtils.js';

const DEG_TO_RAD = Math.PI / 180;
const RAD_TO_DEG = 180 / Math.PI;
const DEFAULT_DE_LAT = 51.1657;
const DEFAULT_DE_LNG = 10.4515;
const ZENITH_OFFICIAL = 90.833;
const ZENITH_CIVIL = 96.0;

export interface DarknessCalculationOptions {
  mode?: NightRideRuleMode;
  offsetMinutes?: number;
}

function normalizeDeg(deg: number): number {
  const m = deg % 360;
  return m < 0 ? m + 360 : m;
}

function normalizeHours(hours: number): number {
  const m = hours % 24;
  return m < 0 ? m + 24 : m;
}

function formatBerlinTimeFromUtcHours(isoDate: string, utcHours: number): string {
  const [y, m, d] = isoDate.split('-').map(Number);
  const wholeHours = Math.floor(utcHours);
  const mins = Math.round((utcHours - wholeHours) * 60);
  const utcMs = Date.UTC(y, m - 1, d, 0, 0, 0, 0) + (wholeHours * 60 + mins) * 60_000;
  const formatted = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Europe/Berlin',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(new Date(utcMs));
  return formatted === '24:00' ? '00:00' : formatted;
}

/**
 * Computes NOAA solar sunrise/sunset UTC hours for a date and geographic coordinate.
 */
function calcSolarEventUtcHours(
  isoDate: string,
  lat: number,
  lng: number,
  event: 'sunrise' | 'sunset',
  zenith = ZENITH_OFFICIAL,
): number {
  const [y, m, d] = isoDate.split('-').map(Number);
  const dayOfYear =
    Math.floor((Date.UTC(y, m - 1, d) - Date.UTC(y, 0, 1)) / 86_400_000) + 1;
  const lngHour = lng / 15;
  const t = dayOfYear + ((event === 'sunrise' ? 6 : 18) - lngHour) / 24;

  const meanAnomaly = 0.9856 * t - 3.289;
  const trueLng = normalizeDeg(
    meanAnomaly +
      1.916 * Math.sin(meanAnomaly * DEG_TO_RAD) +
      0.02 * Math.sin(2 * meanAnomaly * DEG_TO_RAD) +
      282.634,
  );

  let ra = normalizeDeg(
    RAD_TO_DEG * Math.atan(0.91764 * Math.tan(trueLng * DEG_TO_RAD)),
  );
  const lQuad = Math.floor(trueLng / 90) * 90;
  const raQuad = Math.floor(ra / 90) * 90;
  ra = (ra + (lQuad - raQuad)) / 15;

  const sinDec = 0.39782 * Math.sin(trueLng * DEG_TO_RAD);
  const cosDec = Math.cos(Math.asin(sinDec));
  const cosH =
    (Math.cos(zenith * DEG_TO_RAD) - sinDec * Math.sin(lat * DEG_TO_RAD)) /
    (cosDec * Math.cos(lat * DEG_TO_RAD));

  const clampedCosH = Math.max(-1, Math.min(1, cosH));
  const hDeg =
    event === 'sunrise'
      ? 360 - RAD_TO_DEG * Math.acos(clampedCosH)
      : RAD_TO_DEG * Math.acos(clampedCosH);
  const hHours = hDeg / 15;

  const localMeanTime = hHours + ra - 0.06571 * t - 6.622;
  return normalizeHours(localMeanTime - lngHour);
}

export function resolveSchoolDarknessOptions(
  school?: Pick<DrivingSchoolDto, 'nightRideRuleMode' | 'nightRideOffsetMinutes'> | null,
): DarknessCalculationOptions {
  return {
    mode: school?.nightRideRuleMode === 'after_sunset' ? 'after_sunset' : 'after_civil_dusk',
    offsetMinutes:
      typeof school?.nightRideOffsetMinutes === 'number' &&
      Number.isFinite(school.nightRideOffsetMinutes)
        ? Math.max(-60, Math.min(60, Math.round(school.nightRideOffsetMinutes)))
        : 0,
  };
}

export function resolveSchoolReferenceCoords(branches: BranchDto[]): { lat: number; lng: number } {
  const refBranch =
    branches.find((b) => b.isDefaultStart && b.lat !== null && b.lng !== null) ??
    branches.find((b) => b.isActive && b.lat !== null && b.lng !== null) ??
    branches.find((b) => b.lat !== null && b.lng !== null);

  return {
    lat: refBranch?.lat ?? DEFAULT_DE_LAT,
    lng: refBranch?.lng ?? DEFAULT_DE_LNG,
  };
}

/**
 * Calculates local Berlin sunrise, sunset, civil twilight (dawn/dusk), and drivable
 * darkness windows for night lessons. Supports both legacy numeric offsetMinutes
 * (around sunrise/sunset) and configurable rule mode ('after_sunset' | 'after_civil_dusk').
 */
export function calculateDarknessWindow(
  isoDate: string,
  lat: number,
  lng: number,
  offsetOrOptions: number | DarknessCalculationOptions = 30,
): DarknessWindowDto {
  const sunriseUtc = calcSolarEventUtcHours(isoDate, lat, lng, 'sunrise', ZENITH_OFFICIAL);
  const sunsetUtc = calcSolarEventUtcHours(isoDate, lat, lng, 'sunset', ZENITH_OFFICIAL);
  const civilDawnUtc = calcSolarEventUtcHours(isoDate, lat, lng, 'sunrise', ZENITH_CIVIL);
  const civilDuskUtc = calcSolarEventUtcHours(isoDate, lat, lng, 'sunset', ZENITH_CIVIL);

  const sunrise = formatBerlinTimeFromUtcHours(isoDate, sunriseUtc);
  const sunset = formatBerlinTimeFromUtcHours(isoDate, sunsetUtc);
  const civilDawn = formatBerlinTimeFromUtcHours(isoDate, civilDawnUtc);
  const civilDusk = formatBerlinTimeFromUtcHours(isoDate, civilDuskUtc);

  const isLegacyNumber = typeof offsetOrOptions === 'number';
  const mode: NightRideRuleMode = isLegacyNumber
    ? 'after_sunset'
    : offsetOrOptions.mode === 'after_sunset'
      ? 'after_sunset'
      : 'after_civil_dusk';
  const offsetMinutes = isLegacyNumber
    ? offsetOrOptions
    : Math.max(-60, Math.min(60, Math.round(offsetOrOptions.offsetMinutes ?? 0)));

  const morningAnchorMin =
    mode === 'after_sunset' ? timeToMinutes(sunrise) : timeToMinutes(civilDawn);
  const eveningAnchorMin =
    mode === 'after_sunset' ? timeToMinutes(sunset) : timeToMinutes(civilDusk);

  const morningDarkUntil = minutesToTime(
    Math.max(0, Math.min(23 * 60 + 59, morningAnchorMin - offsetMinutes)),
  );
  const eveningDarkFrom = minutesToTime(
    Math.max(0, Math.min(23 * 60 + 59, eveningAnchorMin + offsetMinutes)),
  );

  return {
    date: isoDate,
    weekday: WEEKDAY_LABELS_LONG[getWeekday(isoDate)],
    sunrise,
    sunset,
    civilDawn,
    civilDusk,
    morningDarkUntil,
    eveningDarkFrom,
    ruleMode: mode,
    offsetMinutes,
    nightWindows: [
      { startTime: '00:00', endTime: morningDarkUntil },
      { startTime: eveningDarkFrom, endTime: '23:59' },
    ],
  };
}

export function buildDarknessWindowsForRange(
  rangeStart: string,
  rangeEnd: string,
  branches: BranchDto[],
  offsetOrOptions: number | DarknessCalculationOptions = 30,
): DarknessWindowDto[] {
  const { lat, lng } = resolveSchoolReferenceCoords(branches);
  return getDatesInRange(rangeStart, rangeEnd).map((date) =>
    calculateDarknessWindow(date, lat, lng, offsetOrOptions),
  );
}

export function isTimeRangeInDarkness(
  startTime: string,
  endTime: string,
  darknessWindow: DarknessWindowDto,
): boolean {
  const startMin = timeToMinutes(startTime);
  const endMin = timeToMinutes(endTime);
  return darknessWindow.nightWindows.some((w) => {
    const wStart = timeToMinutes(w.startTime);
    const wEnd = timeToMinutes(w.endTime);
    return startMin >= wStart && endMin <= wEnd;
  });
}

export function evaluateNightRideDarknessWarning(params: {
  date: string;
  startTime: string;
  endTime: string;
  category: RideCategory;
  branches: BranchDto[];
  school?: Pick<DrivingSchoolDto, 'nightRideRuleMode' | 'nightRideOffsetMinutes'> | null;
}): {
  isTooEarly: boolean;
  darknessWindow: DarknessWindowDto;
  warningMessage: string | null;
} {
  const { lat, lng } = resolveSchoolReferenceCoords(params.branches);
  const opts = resolveSchoolDarknessOptions(params.school);
  const darknessWindow = calculateDarknessWindow(params.date, lat, lng, opts);
  if (params.category !== 'night') {
    return { isTooEarly: false, darknessWindow, warningMessage: null };
  }
  const inDarkness = isTimeRangeInDarkness(params.startTime, params.endTime, darknessWindow);
  if (inDarkness) {
    return { isTooEarly: false, darknessWindow, warningMessage: null };
  }
  const ruleLabel =
    opts.mode === 'after_sunset'
      ? `Sonnenuntergang (${darknessWindow.sunset} Uhr${
          opts.offsetMinutes ? ` ${opts.offsetMinutes > 0 ? `+${opts.offsetMinutes}` : opts.offsetMinutes} Min.` : ''
        })`
      : `Ende bürgerliche Dämmerung (${darknessWindow.civilDusk} Uhr${
          opts.offsetMinutes ? ` ${opts.offsetMinutes > 0 ? `+${opts.offsetMinutes}` : opts.offsetMinutes} Min.` : ''
        })`;
  return {
    isTooEarly: true,
    darknessWindow,
    warningMessage: `Dunkelheits-Hinweis: Die Nachtfahrt am ${formatDateDe(
      params.date,
    )} (${params.startTime}–${params.endTime} Uhr) liegt außerhalb des Dunkelfensters. Sonnenuntergang ist um ${darknessWindow.sunset} Uhr, frühester Abendbeginn laut Fahrschul-Regel [${ruleLabel}] ab ${darknessWindow.eveningDarkFrom} Uhr (morgens bis ${darknessWindow.morningDarkUntil} Uhr).`,
  };
}
