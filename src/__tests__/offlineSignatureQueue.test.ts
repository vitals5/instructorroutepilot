import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '../services/apiClient';
import {
  OFFLINE_SIGNATURE_QUEUE_KEY,
  enqueuePendingSignature,
  flushPendingSignatures,
  isLikelyNetworkError,
  loadPendingSignatures,
  removePendingSignature,
} from '../services/offlineSignatureQueue';

function createMemoryStorage(): Storage {
  const store = new Map<string, string>();
  return {
    get length() {
      return store.size;
    },
    clear() {
      store.clear();
    },
    getItem(key: string) {
      return store.has(key) ? store.get(key)! : null;
    },
    key(index: number) {
      return Array.from(store.keys())[index] ?? null;
    },
    removeItem(key: string) {
      store.delete(key);
    },
    setItem(key: string, value: string) {
      store.set(key, String(value));
    },
  };
}

describe('offlineSignatureQueue', () => {
  let storage: Storage;

  beforeEach(() => {
    storage = createMemoryStorage();
  });

  it('persists, deduplicates by rideId, and removes entries cleanly', () => {
    enqueuePendingSignature(
      {
        rideId: 'ride-1',
        studentId: 'stu-1',
        instructorId: 'inst-1',
        signatureData: 'data:image/svg+xml;base64,AAA1',
        lessonTopic: 'Überlandfahrt Bundesstraße',
        signedAt: '2026-12-05T10:00:00.000Z',
      },
      storage,
    );
    enqueuePendingSignature(
      {
        rideId: 'ride-1',
        studentId: 'stu-1',
        instructorId: 'inst-1',
        signatureData: 'data:image/svg+xml;base64,AAA2',
        lessonTopic: 'Überlandfahrt B12',
        signedAt: '2026-12-05T10:05:00.000Z',
      },
      storage,
    );
    enqueuePendingSignature(
      {
        rideId: 'ride-2',
        signatureData: 'data:image/svg+xml;base64,BBB1',
        signedAt: '2026-12-05T11:00:00.000Z',
      },
      storage,
    );

    const list = loadPendingSignatures(storage);
    expect(list).toHaveLength(2);
    expect(list.find((x) => x.rideId === 'ride-1')?.signatureData).toBe(
      'data:image/svg+xml;base64,AAA2',
    );
    expect(storage.getItem(OFFLINE_SIGNATURE_QUEUE_KEY)).toBeTruthy();

    removePendingSignature('ride-1', storage);
    expect(loadPendingSignatures(storage)).toHaveLength(1);
    removePendingSignature('ride-2', storage);
    expect(loadPendingSignatures(storage)).toHaveLength(0);
    expect(storage.getItem(OFFLINE_SIGNATURE_QUEUE_KEY)).toBeNull();
  });

  it('detects transient network errors vs client validation errors', () => {
    expect(isLikelyNetworkError(new TypeError('Failed to fetch'))).toBe(true);
    expect(isLikelyNetworkError(new ApiError('Bad Gateway', 502))).toBe(true);
    expect(isLikelyNetworkError(new ApiError('Rate limited', 429))).toBe(true);
    expect(isLikelyNetworkError(new ApiError('Already signed', 409, { code: 'ALREADY_SIGNED' }))).toBe(false);
    expect(isLikelyNetworkError(new ApiError('Invalid signature', 400))).toBe(false);
  });

  it('flushes queued signatures, retains transient failures, and drops terminal 409 duplicates', async () => {
    enqueuePendingSignature(
      {
        rideId: 'ride-ok',
        signatureData: 'data:image/svg+xml;base64,SIGOK',
        signedAt: '2026-12-05T10:00:00.000Z',
      },
      storage,
    );
    enqueuePendingSignature(
      {
        rideId: 'ride-dup',
        signatureData: 'data:image/svg+xml;base64,SIGDUP',
        signedAt: '2026-12-05T10:05:00.000Z',
      },
      storage,
    );
    enqueuePendingSignature(
      {
        rideId: 'ride-retry',
        signatureData: 'data:image/svg+xml;base64,SIGRETRY',
        signedAt: '2026-12-05T10:10:00.000Z',
      },
      storage,
    );

    const submitFn = vi.fn(async (item: { rideId: string }) => {
      if (item.rideId === 'ride-dup') {
        throw new ApiError('Already signed', 409, { code: 'ALREADY_SIGNED' });
      }
      if (item.rideId === 'ride-retry') {
        throw new TypeError('Failed to fetch');
      }
      return { ok: true };
    });

    const res = await flushPendingSignatures(submitFn, storage);
    expect(res.syncedCount).toBe(1);
    expect(res.droppedCount).toBe(1);
    expect(res.failedCount).toBe(1);
    expect(res.remaining).toHaveLength(1);
    expect(res.remaining[0]?.rideId).toBe('ride-retry');
    expect(res.remaining[0]?.attempts).toBe(1);
  });
});
