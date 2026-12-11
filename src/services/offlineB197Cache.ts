import type { B197ProgressSummaryDto } from '../types/api';

const IDB_DB_NAME = 'irp_offline_b197_db';
const IDB_STORE_NAME = 'b197_progress';
const IDB_VERSION = 1;
export const OFFLINE_B197_CACHE_KEY = 'irp_offline_b197_cache_v1';

export interface CachedB197ProgressEntry {
  studentId: string;
  updatedAt: string;
  progress: B197ProgressSummaryDto;
}

function getStorage(customStorage?: Storage | null): Storage | null {
  if (customStorage !== undefined) return customStorage;
  try {
    return typeof window !== 'undefined' && window.localStorage ? window.localStorage : null;
  } catch {
    return null;
  }
}

function hasIndexedDb(): boolean {
  try {
    return typeof indexedDB !== 'undefined' && typeof indexedDB.open === 'function';
  } catch {
    return false;
  }
}

function openB197Db(): Promise<IDBDatabase | null> {
  if (!hasIndexedDb()) return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(IDB_DB_NAME, IDB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(IDB_STORE_NAME)) {
          db.createObjectStore(IDB_STORE_NAME, { keyPath: 'studentId' });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

function readLocalFallback(customStorage?: Storage | null): Record<string, CachedB197ProgressEntry> {
  const storage = getStorage(customStorage);
  if (!storage) return {};
  try {
    const raw = storage.getItem(OFFLINE_B197_CACHE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    return parsed as Record<string, CachedB197ProgressEntry>;
  } catch {
    return {};
  }
}

function writeLocalFallback(
  map: Record<string, CachedB197ProgressEntry>,
  customStorage?: Storage | null,
): void {
  const storage = getStorage(customStorage);
  if (!storage) return;
  try {
    storage.setItem(OFFLINE_B197_CACHE_KEY, JSON.stringify(map));
  } catch {
    // Ignore quota/private-mode storage errors
  }
}

export async function saveB197ProgressSnapshot(
  studentId: string,
  progress: B197ProgressSummaryDto,
  customStorage?: Storage | null,
): Promise<CachedB197ProgressEntry> {
  const entry: CachedB197ProgressEntry = {
    studentId,
    updatedAt: new Date().toISOString(),
    progress,
  };

  const currentMap = readLocalFallback(customStorage);
  currentMap[studentId] = entry;
  writeLocalFallback(currentMap, customStorage);

  if (customStorage === undefined) {
    const db = await openB197Db();
    if (db) {
      await new Promise<void>((resolve) => {
        try {
          const tx = db.transaction(IDB_STORE_NAME, 'readwrite');
          tx.objectStore(IDB_STORE_NAME).put(entry);
          tx.oncomplete = () => resolve();
          tx.onerror = () => resolve();
        } catch {
          resolve();
        }
      });
      try {
        db.close();
      } catch {
        // Ignore
      }
    }
  }

  return entry;
}

export async function saveB197ProgressBatch(
  entries: Array<{ studentId: string; progress: B197ProgressSummaryDto }>,
  customStorage?: Storage | null,
): Promise<void> {
  if (entries.length === 0) return;
  const now = new Date().toISOString();
  const currentMap = readLocalFallback(customStorage);
  const cachedItems: CachedB197ProgressEntry[] = entries.map((e) => {
    const entry: CachedB197ProgressEntry = {
      studentId: e.studentId,
      updatedAt: now,
      progress: e.progress,
    };
    currentMap[e.studentId] = entry;
    return entry;
  });
  writeLocalFallback(currentMap, customStorage);

  if (customStorage === undefined) {
    const db = await openB197Db();
    if (db) {
      await new Promise<void>((resolve) => {
        try {
          const tx = db.transaction(IDB_STORE_NAME, 'readwrite');
          const store = tx.objectStore(IDB_STORE_NAME);
          for (const item of cachedItems) {
            store.put(item);
          }
          tx.oncomplete = () => resolve();
          tx.onerror = () => resolve();
        } catch {
          resolve();
        }
      });
      try {
        db.close();
      } catch {
        // Ignore
      }
    }
  }
}

export async function loadB197ProgressSnapshot(
  studentId: string,
  customStorage?: Storage | null,
): Promise<CachedB197ProgressEntry | null> {
  if (customStorage === undefined) {
    const db = await openB197Db();
    if (db) {
      const fromIdb = await new Promise<CachedB197ProgressEntry | null>((resolve) => {
        try {
          const tx = db.transaction(IDB_STORE_NAME, 'readonly');
          const req = tx.objectStore(IDB_STORE_NAME).get(studentId);
          req.onsuccess = () => resolve((req.result as CachedB197ProgressEntry) ?? null);
          req.onerror = () => resolve(null);
        } catch {
          resolve(null);
        }
      });
      try {
        db.close();
      } catch {
        // Ignore
      }
      if (fromIdb?.progress) return fromIdb;
    }
  }

  const localMap = readLocalFallback(customStorage);
  return localMap[studentId]?.progress ? localMap[studentId] : null;
}

export async function loadAllB197ProgressSnapshots(
  customStorage?: Storage | null,
): Promise<Record<string, CachedB197ProgressEntry>> {
  const localMap = readLocalFallback(customStorage);
  if (customStorage === undefined) {
    const db = await openB197Db();
    if (db) {
      const allIdb = await new Promise<CachedB197ProgressEntry[]>((resolve) => {
        try {
          const tx = db.transaction(IDB_STORE_NAME, 'readonly');
          const req = tx.objectStore(IDB_STORE_NAME).getAll();
          req.onsuccess = () =>
            resolve(Array.isArray(req.result) ? (req.result as CachedB197ProgressEntry[]) : []);
          req.onerror = () => resolve([]);
        } catch {
          resolve([]);
        }
      });
      try {
        db.close();
      } catch {
        // Ignore
      }
      for (const item of allIdb) {
        if (item?.studentId && item?.progress) {
          localMap[item.studentId] = item;
        }
      }
    }
  }
  return localMap;
}
