import type pg from 'pg';
import { getPool } from '../db.js';
import type { RoutingSettings } from '../types.js';
import { geocodeAddressServer } from './routing.js';

const WORKER_INTERVAL_MS = 25_000;
const DEFAULT_BATCH_LIMIT = 15;
const DEFAULT_DELAY_MS = 1_100;

let workerTimer: NodeJS.Timeout | null = null;
let isWorkerRunning = false;
let rerunRequested = false;

interface PendingStudentGeocodeRow {
  id: string;
  school_id: string | null;
  instructor_id: string | null;
  primary_instructor_id: string | null;
  home_street: string | null;
  home_postal_code: string | null;
  home_city: string | null;
  routing_settings: Partial<RoutingSettings> | null;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Resolves GPS coordinates for pending imported students in small rate-limited batches
 * so bulk CSV/XLSX imports never block HTTP requests or trigger Photon/OSM rate limits.
 */
export async function processPendingStudentGeocodingBatch(options?: {
  db?: pg.Pool | pg.PoolClient;
  limit?: number;
  delayMs?: number;
  geocoder?: (
    address: { street: string; postalCode: string; city: string },
    mode: RoutingSettings['geocodingMode'],
  ) => Promise<{ lat: number; lng: number } | null>;
}): Promise<{
  processed: number;
  resolved: number;
  failed: number;
  skipped: number;
}> {
  const db = options?.db ?? getPool();
  const limit = Math.max(1, Math.min(50, options?.limit ?? DEFAULT_BATCH_LIMIT));
  const delayMs = options?.delayMs ?? DEFAULT_DELAY_MS;
  const geocodeFn = options?.geocoder ?? geocodeAddressServer;

  const { rows } = await db.query<PendingStudentGeocodeRow>(
    `SELECT u.id, u.school_id, u.instructor_id, u.primary_instructor_id,
            u.home_street, u.home_postal_code, u.home_city,
            wr.routing_settings
       FROM users u
       LEFT JOIN work_rules wr ON wr.instructor_id = COALESCE(u.primary_instructor_id, u.instructor_id)
      WHERE u.role = 'student'
        AND u.is_active = TRUE
        AND u.geocoding_status = 'pending'
      ORDER BY u.created_at ASC
      LIMIT $1`,
    [limit],
  );

  const summary = {
    processed: rows.length,
    resolved: 0,
    failed: 0,
    skipped: 0,
  };

  for (let idx = 0; idx < rows.length; idx += 1) {
    const r = rows[idx];
    const street = (r.home_street ?? '').trim();
    const postalCode = (r.home_postal_code ?? '').trim();
    const city = (r.home_city ?? '').trim();

    if (!street && !postalCode && !city) {
      await db.query(
        `UPDATE users SET geocoding_status = 'skipped', updated_at = NOW() WHERE id = $1`,
        [r.id],
      );
      summary.skipped += 1;
      continue;
    }

    const mode: RoutingSettings['geocodingMode'] =
      r.routing_settings?.geocodingMode === 'postal_only' ? 'postal_only' : 'address';

    try {
      const coords = await geocodeFn({ street, postalCode, city }, mode);
      if (coords) {
        await db.query(
          `UPDATE users
              SET home_lat = $1,
                  home_lng = $2,
                  geocoding_status = 'resolved',
                  updated_at = NOW()
            WHERE id = $3`,
          [coords.lat, coords.lng, r.id],
        );
        summary.resolved += 1;
      } else {
        await db.query(
          `UPDATE users SET geocoding_status = 'failed', updated_at = NOW() WHERE id = $1`,
          [r.id],
        );
        summary.failed += 1;
      }
    } catch {
      await db.query(
        `UPDATE users SET geocoding_status = 'failed', updated_at = NOW() WHERE id = $1`,
        [r.id],
      );
      summary.failed += 1;
    }

    if (delayMs > 0 && idx < rows.length - 1) {
      await sleep(delayMs);
    }
  }

  return summary;
}

export function triggerStudentGeocodingWorkerSoon(): void {
  if (isWorkerRunning) {
    rerunRequested = true;
    return;
  }
  void (async () => {
    if (isWorkerRunning) {
      rerunRequested = true;
      return;
    }
    isWorkerRunning = true;
    try {
      let rounds = 0;
      do {
        rerunRequested = false;
        const res = await processPendingStudentGeocodingBatch({ limit: DEFAULT_BATCH_LIMIT });
        rounds += 1;
        // Keep draining full batch queues up to 10 consecutive rounds (~150 addresses)
        if (res.processed >= DEFAULT_BATCH_LIMIT && rounds < 10) {
          rerunRequested = true;
        }
      } while (rerunRequested);
    } catch (err) {
      console.error('[geocoding-worker] Sofortverarbeitung fehlgeschlagen:', err);
    } finally {
      isWorkerRunning = false;
    }
  })();
}

export function startGeocodingWorker(): void {
  if (workerTimer) return;
  workerTimer = setInterval(async () => {
    if (isWorkerRunning) return;
    isWorkerRunning = true;
    try {
      const res = await processPendingStudentGeocodingBatch({ limit: DEFAULT_BATCH_LIMIT });
      if (res.processed > 0) {
        console.log('[geocoding-worker] Verarbeitet:', JSON.stringify(res));
      }
    } catch (err) {
      console.error('[geocoding-worker] Tick-Fehler:', err);
    } finally {
      isWorkerRunning = false;
    }
  }, WORKER_INTERVAL_MS);
  workerTimer.unref();
}

export function stopGeocodingWorker(): void {
  if (workerTimer) {
    clearInterval(workerTimer);
    workerTimer = null;
  }
}
