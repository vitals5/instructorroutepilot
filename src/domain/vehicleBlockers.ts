import { addDays, formatDateDe, isValidIsoDate } from './dateUtils';
import type {
  VehicleBlockedPeriodDto,
  VehicleBlockType,
  VehicleDto,
} from '../types/api';

export const VEHICLE_BLOCK_TYPE_LABELS: Record<VehicleBlockType, string> = {
  maintenance: 'Inspektion / Service',
  inspection: 'HU / AU',
  tire_change: 'Reifenwechsel',
  repair: 'Reparatur / Unfall',
  charging: 'E-Auto Ladefenster',
  other: 'Sonstiges',
};

export const ALL_VEHICLE_BLOCK_TYPES: VehicleBlockType[] = [
  'maintenance',
  'inspection',
  'tire_change',
  'repair',
  'charging',
  'other',
];

export function getVehicleBlockBadgeClass(blockType: VehicleBlockType): string {
  switch (blockType) {
    case 'charging':
      return 'border-sky-300 bg-sky-50 text-sky-900';
    case 'repair':
      return 'border-rose-300 bg-rose-50 text-rose-900';
    case 'inspection':
      return 'border-amber-300 bg-amber-50 text-amber-900';
    default:
      return 'border-orange-300 bg-orange-50 text-orange-900';
  }
}

const berlinWallFormatter = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Europe/Berlin',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hour12: false,
});

function getBerlinWallClockAsUtcMs(utcMs: number): number {
  const parts = berlinWallFormatter.formatToParts(new Date(utcMs));
  const map: Record<string, string> = {};
  for (const part of parts) {
    if (part.type !== 'literal') {
      map[part.type] = part.value;
    }
  }
  return Date.UTC(
    Number(map.year),
    Number(map.month) - 1,
    Number(map.day),
    Number(map.hour) % 24,
    Number(map.minute),
    Number(map.second),
    0,
  );
}

export function berlinDateTimeToIso(dateIso: string, hhmm: string): string | null {
  if (!isValidIsoDate(dateIso) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(hhmm)) {
    return null;
  }
  const [y, m, d] = dateIso.split('-').map(Number);
  const [hh, mm] = hhmm.split(':').map(Number);
  const targetWallUtcMs = Date.UTC(y, m - 1, d, hh, mm, 0, 0);
  const initialOffsetMs = getBerlinWallClockAsUtcMs(targetWallUtcMs) - targetWallUtcMs;
  const firstCandidateMs = targetWallUtcMs - initialOffsetMs;
  const refinedOffsetMs = getBerlinWallClockAsUtcMs(firstCandidateMs) - firstCandidateMs;
  return new Date(targetWallUtcMs - refinedOffsetMs).toISOString();
}

export function isoToBerlinDateTime(isoTimestamp: string): {
  date: string;
  time: string;
} {
  const dt = new Date(isoTimestamp);
  if (Number.isNaN(dt.getTime())) {
    return { date: '', time: '' };
  }
  const parts = berlinWallFormatter.formatToParts(dt);
  const map: Record<string, string> = {};
  for (const part of parts) {
    if (part.type !== 'literal') {
      map[part.type] = part.value;
    }
  }
  const hh = String(Number(map.hour ?? 0) % 24).padStart(2, '0');
  const mm = String(Number(map.minute ?? 0)).padStart(2, '0');
  return {
    date: `${map.year}-${map.month}-${map.day}`,
    time: `${hh}:${mm}`,
  };
}

export function expandVehicleBlockerForDate(
  blocker: VehicleBlockedPeriodDto,
  targetDate: string,
): { startTime: string; endTime: string } | null {
  const start = isoToBerlinDateTime(blocker.startAt);
  const end = isoToBerlinDateTime(blocker.endAt);
  if (!start.date || !end.date) return null;
  if (targetDate < start.date || targetDate > end.date) return null;
  const startTime = targetDate === start.date ? start.time : '00:00';
  const endTime = targetDate === end.date ? end.time : '23:59';
  if (endTime <= startTime) return null;
  return { startTime, endTime };
}

export function formatBlockerRangeLabel(blocker: VehicleBlockedPeriodDto): string {
  const start = isoToBerlinDateTime(blocker.startAt);
  const end = isoToBerlinDateTime(blocker.endAt);
  if (!start.date || !end.date) return '';
  if (start.date === end.date) {
    return `${formatDateDe(start.date)}, ${start.time}–${end.time} Uhr`;
  }
  return `${formatDateDe(start.date)} ${start.time} – ${formatDateDe(end.date)} ${end.time}`;
}

export function getEffectiveEvMaxDriveMinutesClient(
  v: Pick<VehicleDto, 'isElectric' | 'maxConsecutiveDriveMinutes' | 'electricSeasonProfile'>,
): number {
  if (!v.isElectric || !v.maxConsecutiveDriveMinutes || v.maxConsecutiveDriveMinutes <= 0) {
    return 0;
  }
  if (v.electricSeasonProfile === 'winter') {
    return Math.max(45, Math.round(v.maxConsecutiveDriveMinutes * 0.8));
  }
  return v.maxConsecutiveDriveMinutes;
}

export function getInspectionDueStatus(
  nextInspectionDueDate: string | null | undefined,
  todayIsoDate: string,
): {
  status: 'overdue' | 'due_soon' | 'ok' | 'none';
  daysRemaining: number | null;
  label: string | null;
} {
  if (!nextInspectionDueDate || !isValidIsoDate(nextInspectionDueDate)) {
    return { status: 'none', daysRemaining: null, label: null };
  }
  const [ty, tm, td] = todayIsoDate.split('-').map(Number);
  const [dy, dm, dd] = nextInspectionDueDate.split('-').map(Number);
  const todayUtc = Date.UTC(ty, tm - 1, td);
  const dueUtc = Date.UTC(dy, dm - 1, dd);
  const daysRemaining = Math.round((dueUtc - todayUtc) / 86_400_000);
  if (daysRemaining < 0) {
    return {
      status: 'overdue',
      daysRemaining,
      label: `HU/AU überfällig (${formatDateDe(nextInspectionDueDate)})`,
    };
  }
  if (daysRemaining <= 30) {
    return {
      status: 'due_soon',
      daysRemaining,
      label:
        daysRemaining === 0
          ? `HU/AU heute fällig`
          : `HU/AU in ${daysRemaining} Tag${daysRemaining === 1 ? '' : 'en'} (${formatDateDe(nextInspectionDueDate)})`,
    };
  }
  return {
    status: 'ok',
    daysRemaining,
    label: `HU/AU: ${formatDateDe(nextInspectionDueDate)}`,
  };
}

export function computeDefaultBlockerEndDate(startDate: string): string {
  return isValidIsoDate(startDate) ? startDate : addDays(startDate, 0);
}
