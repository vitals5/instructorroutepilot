import type { AvailabilityPriority, AvailabilitySlotDto, StudentDto } from '../types/api';
import { getWeekdayNumber, timeToMinutes } from './dateUtils';

export function resolveAvailabilityPriority(
  slot: Pick<AvailabilitySlotDto, 'isExclusion' | 'priority'>,
): AvailabilityPriority {
  if (slot.isExclusion || slot.priority === 'blocked') {
    return 'blocked';
  }
  if (slot.priority === 'preferred') {
    return 'preferred';
  }
  return 'available';
}

export function isAvailabilitySlotActiveOnDate(
  slot: Pick<AvailabilitySlotDto, 'validFrom' | 'validUntil'>,
  dateIso: string,
): boolean {
  if (slot.validFrom && dateIso < slot.validFrom) return false;
  if (slot.validUntil && dateIso > slot.validUntil) return false;
  return true;
}

export function isAvailabilitySlotExpired(
  slot: Pick<AvailabilitySlotDto, 'validUntil'>,
  referenceDateIso: string,
): boolean {
  return Boolean(slot.validUntil && slot.validUntil < referenceDateIso);
}

export function evaluateStudentSlotPreference(
  student: Pick<StudentDto, 'availabilities' | 'intensivePeriods'>,
  dateIso: string,
  startMin: number,
  endMin: number,
): 'blocked' | 'preferred' | 'available' | 'unspecified' {
  const weekdayNum = getWeekdayNumber(dateIso);
  const availabilities = student.availabilities ?? [];

  for (const slot of availabilities) {
    if (resolveAvailabilityPriority(slot) !== 'blocked') continue;
    if (!isAvailabilitySlotActiveOnDate(slot, dateIso)) continue;
    const applies =
      (slot.specificDate !== null && slot.specificDate === dateIso) ||
      (slot.specificDate === null && slot.dayOfWeek === weekdayNum);
    if (!applies) continue;
    const sStart = timeToMinutes(slot.startTime);
    const sEnd = timeToMinutes(slot.endTime);
    if (startMin < sEnd && sStart < endMin) {
      return 'blocked';
    }
  }

  let matchedPositive = false;
  for (const slot of availabilities) {
    const prio = resolveAvailabilityPriority(slot);
    if (prio === 'blocked') continue;
    if (!isAvailabilitySlotActiveOnDate(slot, dateIso)) continue;
    const applies =
      (slot.specificDate !== null && slot.specificDate === dateIso) ||
      (slot.specificDate === null && slot.dayOfWeek === weekdayNum);
    if (!applies) continue;
    const sStart = timeToMinutes(slot.startTime);
    const sEnd = timeToMinutes(slot.endTime);
    if (startMin >= sStart && endMin <= sEnd) {
      if (prio === 'preferred') return 'preferred';
      matchedPositive = true;
    }
  }

  if (matchedPositive) return 'available';
  return 'unspecified';
}
