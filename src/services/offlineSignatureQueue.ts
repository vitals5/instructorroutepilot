import type { RideTransmissionType } from '../types/api';
import { ApiError } from './apiClient';

export const OFFLINE_SIGNATURE_QUEUE_KEY = 'irp_offline_signature_queue_v1';

export interface PendingOfflineSignatureItem {
  rideId: string;
  studentId?: string;
  instructorId?: string;
  signatureData: string;
  lessonTopic?: string | null;
  signedAt: string;
  transmissionUsed?: RideTransmissionType | null;
  manualMinutes?: number | null;
  isB197TestDrive?: boolean;
  b197TestDriveDurationMin?: number | null;
  b197TestDriveUrbanRuralConfirmed?: boolean;
  b197TestDrivePassed?: boolean;
  createdAt: string;
  attempts: number;
  lastError?: string | null;
}

function getStorage(customStorage?: Storage | null): Storage | null {
  if (customStorage !== undefined) return customStorage;
  try {
    return typeof window !== 'undefined' && window.localStorage ? window.localStorage : null;
  } catch {
    return null;
  }
}

export function loadPendingSignatures(customStorage?: Storage | null): PendingOfflineSignatureItem[] {
  const storage = getStorage(customStorage);
  if (!storage) return [];
  try {
    const raw = storage.getItem(OFFLINE_SIGNATURE_QUEUE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is PendingOfflineSignatureItem =>
        Boolean(item) &&
        typeof item === 'object' &&
        typeof item.rideId === 'string' &&
        typeof item.signatureData === 'string' &&
        typeof item.signedAt === 'string',
    );
  } catch {
    return [];
  }
}

function savePendingSignatures(
  items: PendingOfflineSignatureItem[],
  customStorage?: Storage | null,
): PendingOfflineSignatureItem[] {
  const storage = getStorage(customStorage);
  if (storage) {
    try {
      if (items.length === 0) {
        storage.removeItem(OFFLINE_SIGNATURE_QUEUE_KEY);
      } else {
        storage.setItem(OFFLINE_SIGNATURE_QUEUE_KEY, JSON.stringify(items));
      }
    } catch {
      // Ignore quota/private-mode storage errors cleanly
    }
  }
  return items;
}

export function enqueuePendingSignature(
  entry: Omit<PendingOfflineSignatureItem, 'createdAt' | 'attempts' | 'lastError'>,
  customStorage?: Storage | null,
): PendingOfflineSignatureItem[] {
  const current = loadPendingSignatures(customStorage).filter((x) => x.rideId !== entry.rideId);
  const next: PendingOfflineSignatureItem = {
    ...entry,
    createdAt: new Date().toISOString(),
    attempts: 0,
    lastError: null,
  };
  return savePendingSignatures([...current, next], customStorage);
}

export function removePendingSignature(
  rideId: string,
  customStorage?: Storage | null,
): PendingOfflineSignatureItem[] {
  const next = loadPendingSignatures(customStorage).filter((x) => x.rideId !== rideId);
  return savePendingSignatures(next, customStorage);
}

export function isLikelyNetworkError(err: unknown): boolean {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return true;
  }
  if (err instanceof ApiError) {
    return err.status === 0 || err.status >= 500 || err.status === 408 || err.status === 429;
  }
  if (err instanceof TypeError) {
    return true;
  }
  const msg = err instanceof Error ? err.message.toLowerCase() : String(err ?? '').toLowerCase();
  return (
    msg.includes('failed to fetch') ||
    msg.includes('networkerror') ||
    msg.includes('network request failed') ||
    msg.includes('timeout') ||
    msg.includes('aborted') ||
    msg.includes('offline')
  );
}

export async function flushPendingSignatures(
  submitFn: (item: PendingOfflineSignatureItem) => Promise<unknown>,
  customStorage?: Storage | null,
): Promise<{
  syncedCount: number;
  failedCount: number;
  droppedCount: number;
  remaining: PendingOfflineSignatureItem[];
}> {
  const queue = loadPendingSignatures(customStorage);
  if (queue.length === 0) {
    return { syncedCount: 0, failedCount: 0, droppedCount: 0, remaining: [] };
  }

  let syncedCount = 0;
  let failedCount = 0;
  let droppedCount = 0;
  const remaining: PendingOfflineSignatureItem[] = [];

  for (const item of queue) {
    try {
      await submitFn(item);
      syncedCount += 1;
    } catch (err) {
      const isTerminalClientErr =
        err instanceof ApiError &&
        err.status >= 400 &&
        err.status < 500 &&
        err.status !== 408 &&
        err.status !== 429;

      if (isTerminalClientErr) {
        // Already signed elsewhere (409) or deleted (404) or invalid payload -> drop so queue doesn't stall
        droppedCount += 1;
      } else {
        failedCount += 1;
        remaining.push({
          ...item,
          attempts: (item.attempts || 0) + 1,
          lastError: err instanceof Error ? err.message : 'Synchronisation fehlgeschlagen',
        });
      }
    }
  }

  savePendingSignatures(remaining, customStorage);
  return { syncedCount, failedCount, droppedCount, remaining };
}
