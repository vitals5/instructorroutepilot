import net from 'node:net';

export const AUTH_IP_LIMIT_PER_MIN = 10;
export const AUTH_IP_LIMIT_PER_HOUR = 30;
export const REFRESH_IP_LIMIT_PER_MIN = 30;
export const REFRESH_IP_LIMIT_PER_HOUR = 120;
export const REGISTER_IP_LIMIT_PER_HOUR = 3;
export const REGISTER_IP_LIMIT_PER_DAY = 5;
export const RESEND_COOLDOWN_MS = 60 * 1000;
export const RESEND_LIMIT_PER_HOUR = 3;
export const ICAL_FEED_IP_LIMIT_PER_MIN = 120;
export const ICAL_FEED_INVALID_LIMIT_PER_WINDOW = 20;
export const ICAL_FEED_INVALID_WINDOW_MS = 15 * 60 * 1000;

export const EMAIL_FAIL_WINDOW_MS = 15 * 60 * 1000;
export const EMAIL_LOCKOUT_THRESHOLD = 5;
export const BASE_LOCKOUT_MINUTES = 15;
export const MAX_LOCKOUT_MINUTES = 240;
export const LOCKOUT_ESCALATION_WINDOW_MS = 24 * 60 * 60 * 1000;

const MAX_STORE_ENTRIES = 5000;
const ONE_MIN_MS = 60 * 1000;
const ONE_HOUR_MS = 60 * 60 * 1000;
const ONE_DAY_MS = 24 * 60 * 60 * 1000;

class BoundedMap<K, V> {
  private readonly map = new Map<K, V>();
  private readonly maxEntries: number;

  constructor(maxEntries = MAX_STORE_ENTRIES) {
    this.maxEntries = maxEntries;
  }

  get(key: K): V | undefined {
    const existing = this.map.get(key);
    if (existing !== undefined) {
      // Refresh LRU insertion order
      this.map.delete(key);
      this.map.set(key, existing);
    }
    return existing;
  }

  set(key: K, value: V): void {
    if (this.map.has(key)) {
      this.map.delete(key);
    } else if (this.map.size >= this.maxEntries) {
      const oldestKey = this.map.keys().next().value;
      if (oldestKey !== undefined) {
        this.map.delete(oldestKey);
      }
    }
    this.map.set(key, value);
  }

  delete(key: K): boolean {
    return this.map.delete(key);
  }

  clear(): void {
    this.map.clear();
  }

  entries(): IterableIterator<[K, V]> {
    return this.map.entries();
  }
}

interface EmailLockoutEntry {
  failedAttempts: number;
  lastFailedAt: number;
  lockedUntil: number | null;
  lockoutCount24h: number;
  lastLockoutAt: number | null;
}

const ipRateStore = new BoundedMap<string, number[]>(MAX_STORE_ENTRIES);
const registerIpRateStore = new BoundedMap<string, number[]>(MAX_STORE_ENTRIES);
const resendEmailRateStore = new BoundedMap<string, number[]>(MAX_STORE_ENTRIES);
const ipLoginFailureStore = new BoundedMap<string, number[]>(MAX_STORE_ENTRIES);
const emailFailureStore = new BoundedMap<string, EmailLockoutEntry>(MAX_STORE_ENTRIES);
const icalFeedIpStore = new BoundedMap<string, number[]>(MAX_STORE_ENTRIES);
const icalInvalidTokenStore = new BoundedMap<string, number[]>(MAX_STORE_ENTRIES);

export function pruneRateLimitStores(now = Date.now()): void {
  for (const [k, list] of Array.from(ipRateStore.entries())) {
    const fresh = list.filter((ts) => ts > now - ONE_HOUR_MS);
    if (fresh.length === 0) ipRateStore.delete(k);
    else if (fresh.length !== list.length) ipRateStore.set(k, fresh);
  }
  for (const [k, list] of Array.from(registerIpRateStore.entries())) {
    const fresh = list.filter((ts) => ts > now - ONE_DAY_MS);
    if (fresh.length === 0) registerIpRateStore.delete(k);
    else if (fresh.length !== list.length) registerIpRateStore.set(k, fresh);
  }
  for (const [k, list] of Array.from(resendEmailRateStore.entries())) {
    const fresh = list.filter((ts) => ts > now - ONE_HOUR_MS);
    if (fresh.length === 0) resendEmailRateStore.delete(k);
    else if (fresh.length !== list.length) resendEmailRateStore.set(k, fresh);
  }
  for (const [k, list] of Array.from(ipLoginFailureStore.entries())) {
    const fresh = list.filter((ts) => ts > now - EMAIL_FAIL_WINDOW_MS);
    if (fresh.length === 0) ipLoginFailureStore.delete(k);
    else if (fresh.length !== list.length) ipLoginFailureStore.set(k, fresh);
  }
  for (const [k, entry] of Array.from(emailFailureStore.entries())) {
    const expiredFail = now - entry.lastFailedAt > EMAIL_FAIL_WINDOW_MS;
    const expiredLock = !entry.lockedUntil || entry.lockedUntil <= now;
    const expiredEscalation =
      !entry.lastLockoutAt || now - entry.lastLockoutAt > LOCKOUT_ESCALATION_WINDOW_MS;
    if (expiredFail && expiredLock && expiredEscalation) {
      emailFailureStore.delete(k);
    }
  }
  for (const [k, list] of Array.from(icalFeedIpStore.entries())) {
    const fresh = list.filter((ts) => ts > now - ONE_MIN_MS);
    if (fresh.length === 0) icalFeedIpStore.delete(k);
    else if (fresh.length !== list.length) icalFeedIpStore.set(k, fresh);
  }
  for (const [k, list] of Array.from(icalInvalidTokenStore.entries())) {
    const fresh = list.filter((ts) => ts > now - ICAL_FEED_INVALID_WINDOW_MS);
    if (fresh.length === 0) icalInvalidTokenStore.delete(k);
    else if (fresh.length !== list.length) icalInvalidTokenStore.set(k, fresh);
  }
}

const cleanupInterval = setInterval(() => {
  pruneRateLimitStores();
}, 5 * 60 * 1000);
cleanupInterval.unref();

export function normalizeIp(raw: string | undefined | null): string {
  if (!raw || typeof raw !== 'string') return '';
  let trimmed = raw.trim();
  if (trimmed.toLowerCase().startsWith('::ffff:')) {
    trimmed = trimmed.slice('::ffff:'.length);
  }
  return net.isIP(trimmed) !== 0 ? trimmed : '';
}

export function isTrustedProxyIp(rawIp: string | undefined | null): boolean {
  const ip = normalizeIp(rawIp);
  if (!ip) return false;
  if (ip === '::1') return true;
  const lower = ip.toLowerCase();
  if (lower.startsWith('fc') || lower.startsWith('fd')) return true;
  if (!net.isIPv4(ip)) return false;

  const octets = ip.split('.').map((part) => Number(part));
  if (octets.length !== 4 || octets.some((n) => !Number.isInteger(n))) return false;
  const [a, b] = octets;
  if (a === 127) return true; // 127.0.0.0/8 loopback (cloudflared local tunnel)
  if (a === 10) return true; // 10.0.0.0/8 private
  if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12 docker bridge
  if (a === 192 && b === 168) return true; // 192.168.0.0/16 private
  if (a === 169 && b === 254) return true; // link-local
  return false;
}

export function extractClientIp(request: {
  headers: Record<string, string | string[] | undefined>;
  socket?: { remoteAddress?: string };
  ip?: string;
}): string {
  const remoteIp = normalizeIp(request.socket?.remoteAddress || request.ip || '');
  if (isTrustedProxyIp(remoteIp)) {
    const cfRaw = request.headers['cf-connecting-ip'];
    const cfVal = Array.isArray(cfRaw) ? cfRaw[0] : cfRaw;
    const cfIp = normalizeIp(cfVal);
    if (cfIp) return cfIp;
  }
  return remoteIp || 'unknown';
}

export function anonymizeIp(rawIp: string | undefined | null): string {
  const ip = normalizeIp(rawIp);
  if (!ip) return 'unknown';
  if (net.isIPv4(ip)) {
    const parts = ip.split('.');
    return `${parts[0]}.${parts[1]}.${parts[2]}.0`;
  }
  if (net.isIPv6(ip)) {
    const groups = ip.split(':').filter((g) => g.length > 0);
    return `${groups.slice(0, 3).join(':') || '::'}::`;
  }
  return 'unknown';
}

export function checkAuthIpRateLimit(
  ip: string,
  bucket: 'auth' | 'refresh' = 'auth',
  nowMs = Date.now(),
): {
  allowed: boolean;
  retryAfterSec: number;
  minuteCount: number;
  hourCount: number;
} {
  const key = `${bucket}:${ip || 'unknown'}`;
  const maxPerMin = bucket === 'refresh' ? REFRESH_IP_LIMIT_PER_MIN : AUTH_IP_LIMIT_PER_MIN;
  const maxPerHour = bucket === 'refresh' ? REFRESH_IP_LIMIT_PER_HOUR : AUTH_IP_LIMIT_PER_HOUR;

  const existing = (ipRateStore.get(key) ?? []).filter((ts) => ts > nowMs - ONE_HOUR_MS);
  const lastMin = existing.filter((ts) => ts > nowMs - ONE_MIN_MS);

  if (lastMin.length >= maxPerMin) {
    const retryAfterSec = Math.max(1, Math.ceil((lastMin[0] + ONE_MIN_MS - nowMs) / 1000));
    ipRateStore.set(key, existing);
    return {
      allowed: false,
      retryAfterSec,
      minuteCount: lastMin.length,
      hourCount: existing.length,
    };
  }

  if (existing.length >= maxPerHour) {
    const retryAfterSec = Math.max(1, Math.ceil((existing[0] + ONE_HOUR_MS - nowMs) / 1000));
    ipRateStore.set(key, existing);
    return {
      allowed: false,
      retryAfterSec,
      minuteCount: lastMin.length,
      hourCount: existing.length,
    };
  }

  existing.push(nowMs);
  ipRateStore.set(key, existing);
  return {
    allowed: true,
    retryAfterSec: 0,
    minuteCount: lastMin.length + 1,
    hourCount: existing.length,
  };
}

export function computeNextUserLockoutState(
  current: {
    failedAttempts: number;
    lastFailedAt: Date | number | null;
    lockoutCount24h: number;
    lastLockoutAt: Date | number | null;
  },
  nowMs = Date.now(),
): {
  locked: boolean;
  lockMinutes: number;
  retryAfterSec: number;
  failedAttempts: number;
  lastFailedAt: Date;
  lockedUntil: Date | null;
  lockoutCount24h: number;
  lastLockoutAt: Date | null;
  failureCountForCaptcha: number;
} {
  const lastFailMs =
    current.lastFailedAt instanceof Date
      ? current.lastFailedAt.getTime()
      : typeof current.lastFailedAt === 'number'
        ? current.lastFailedAt
        : null;
  const lastLockMs =
    current.lastLockoutAt instanceof Date
      ? current.lastLockoutAt.getTime()
      : typeof current.lastLockoutAt === 'number'
        ? current.lastLockoutAt
        : null;

  const recentLockoutCount =
    lastLockMs !== null && nowMs - lastLockMs < LOCKOUT_ESCALATION_WINDOW_MS
      ? Math.max(0, current.lockoutCount24h)
      : 0;

  const baseAttempts =
    lastFailMs !== null && nowMs - lastFailMs <= EMAIL_FAIL_WINDOW_MS
      ? Math.max(0, current.failedAttempts)
      : 0;

  const nextAttempts = baseAttempts + 1;

  if (nextAttempts >= EMAIL_LOCKOUT_THRESHOLD) {
    const nextLockoutCount = recentLockoutCount + 1;
    const lockMinutes = Math.min(
      MAX_LOCKOUT_MINUTES,
      BASE_LOCKOUT_MINUTES * 2 ** (nextLockoutCount - 1),
    );
    const lockedUntil = new Date(nowMs + lockMinutes * ONE_MIN_MS);
    return {
      locked: true,
      lockMinutes,
      retryAfterSec: lockMinutes * 60,
      failedAttempts: 0,
      lastFailedAt: new Date(nowMs),
      lockedUntil,
      lockoutCount24h: nextLockoutCount,
      lastLockoutAt: new Date(nowMs),
      failureCountForCaptcha: EMAIL_LOCKOUT_THRESHOLD,
    };
  }

  return {
    locked: false,
    lockMinutes: 0,
    retryAfterSec: 0,
    failedAttempts: nextAttempts,
    lastFailedAt: new Date(nowMs),
    lockedUntil: null,
    lockoutCount24h: recentLockoutCount,
    lastLockoutAt: lastLockMs !== null ? new Date(lastLockMs) : null,
    failureCountForCaptcha: nextAttempts,
  };
}

export function getEmailLockoutState(
  normalizedEmail: string,
  nowMs = Date.now(),
): {
  locked: boolean;
  retryAfterSec: number;
  failureCount: number;
} {
  const entry = emailFailureStore.get(normalizedEmail);
  if (!entry) {
    return { locked: false, retryAfterSec: 0, failureCount: 0 };
  }
  const locked = Boolean(entry.lockedUntil && entry.lockedUntil > nowMs);
  const retryAfterSec = locked
    ? Math.max(1, Math.ceil((entry.lockedUntil! - nowMs) / 1000))
    : 0;
  const activeFails =
    nowMs - entry.lastFailedAt <= EMAIL_FAIL_WINDOW_MS ? entry.failedAttempts : 0;

  return {
    locked,
    retryAfterSec,
    failureCount: locked ? EMAIL_LOCKOUT_THRESHOLD : activeFails,
  };
}

export function recordEmailFailure(
  normalizedEmail: string,
  nowMs = Date.now(),
): {
  locked: boolean;
  retryAfterSec: number;
  lockDurationMin: number;
  failureCount: number;
} {
  const prev = emailFailureStore.get(normalizedEmail);
  const next = computeNextUserLockoutState(
    {
      failedAttempts: prev?.failedAttempts ?? 0,
      lastFailedAt: prev?.lastFailedAt ?? null,
      lockoutCount24h: prev?.lockoutCount24h ?? 0,
      lastLockoutAt: prev?.lastLockoutAt ?? null,
    },
    nowMs,
  );

  emailFailureStore.set(normalizedEmail, {
    failedAttempts: next.failedAttempts,
    lastFailedAt: next.lastFailedAt.getTime(),
    lockedUntil: next.lockedUntil ? next.lockedUntil.getTime() : null,
    lockoutCount24h: next.lockoutCount24h,
    lastLockoutAt: next.lastLockoutAt ? next.lastLockoutAt.getTime() : null,
  });

  return {
    locked: next.locked,
    retryAfterSec: next.retryAfterSec,
    lockDurationMin: next.lockMinutes,
    failureCount: next.failureCountForCaptcha,
  };
}

export function clearEmailFailures(normalizedEmail: string): void {
  emailFailureStore.delete(normalizedEmail);
}

export function recordIpLoginFailure(ip: string, nowMs = Date.now()): number {
  const key = ip || 'unknown';
  const list = (ipLoginFailureStore.get(key) ?? []).filter(
    (ts) => ts > nowMs - EMAIL_FAIL_WINDOW_MS,
  );
  list.push(nowMs);
  ipLoginFailureStore.set(key, list);
  return list.length;
}

export function getIpLoginFailureCount(ip: string, nowMs = Date.now()): number {
  const key = ip || 'unknown';
  const list = (ipLoginFailureStore.get(key) ?? []).filter(
    (ts) => ts > nowMs - EMAIL_FAIL_WINDOW_MS,
  );
  return list.length;
}

export function checkRegistrationIpRateLimit(
  ip: string,
  nowMs = Date.now(),
): {
  allowed: boolean;
  retryAfterSec: number;
  hourCount: number;
  dayCount: number;
} {
  const key = ip || 'unknown';
  const dayList = (registerIpRateStore.get(key) ?? []).filter(
    (ts) => ts > nowMs - ONE_DAY_MS,
  );
  const hourList = dayList.filter((ts) => ts > nowMs - ONE_HOUR_MS);

  if (hourList.length >= REGISTER_IP_LIMIT_PER_HOUR) {
    const retryAfterSec = Math.max(
      1,
      Math.ceil((hourList[0] + ONE_HOUR_MS - nowMs) / 1000),
    );
    registerIpRateStore.set(key, dayList);
    return {
      allowed: false,
      retryAfterSec,
      hourCount: hourList.length,
      dayCount: dayList.length,
    };
  }

  if (dayList.length >= REGISTER_IP_LIMIT_PER_DAY) {
    const retryAfterSec = Math.max(
      1,
      Math.ceil((dayList[0] + ONE_DAY_MS - nowMs) / 1000),
    );
    registerIpRateStore.set(key, dayList);
    return {
      allowed: false,
      retryAfterSec,
      hourCount: hourList.length,
      dayCount: dayList.length,
    };
  }

  dayList.push(nowMs);
  registerIpRateStore.set(key, dayList);
  return {
    allowed: true,
    retryAfterSec: 0,
    hourCount: hourList.length + 1,
    dayCount: dayList.length,
  };
}

export function checkResendEmailRateLimit(
  normalizedEmail: string,
  nowMs = Date.now(),
): {
  allowed: boolean;
  retryAfterSec: number;
  hourCount: number;
} {
  const key = normalizedEmail.trim().toLowerCase() || 'unknown';
  const list = (resendEmailRateStore.get(key) ?? []).filter(
    (ts) => ts > nowMs - ONE_HOUR_MS,
  );

  const lastTs = list.length > 0 ? list[list.length - 1] : null;
  if (lastTs !== null && nowMs - lastTs < RESEND_COOLDOWN_MS) {
    const retryAfterSec = Math.max(
      1,
      Math.ceil((lastTs + RESEND_COOLDOWN_MS - nowMs) / 1000),
    );
    resendEmailRateStore.set(key, list);
    return {
      allowed: false,
      retryAfterSec,
      hourCount: list.length,
    };
  }

  if (list.length >= RESEND_LIMIT_PER_HOUR) {
    const retryAfterSec = Math.max(
      1,
      Math.ceil((list[0] + ONE_HOUR_MS - nowMs) / 1000),
    );
    resendEmailRateStore.set(key, list);
    return {
      allowed: false,
      retryAfterSec,
      hourCount: list.length,
    };
  }

  list.push(nowMs);
  resendEmailRateStore.set(key, list);
  return {
    allowed: true,
    retryAfterSec: 0,
    hourCount: list.length,
  };
}

export function checkIcalFeedIpRateLimit(
  ip: string,
  nowMs = Date.now(),
): {
  allowed: boolean;
  retryAfterSec: number;
  minuteCount: number;
} {
  const key = ip || 'unknown';
  const list = (icalFeedIpStore.get(key) ?? []).filter((ts) => ts > nowMs - ONE_MIN_MS);
  if (list.length >= ICAL_FEED_IP_LIMIT_PER_MIN) {
    const retryAfterSec = Math.max(1, Math.ceil((list[0] + ONE_MIN_MS - nowMs) / 1000));
    icalFeedIpStore.set(key, list);
    return {
      allowed: false,
      retryAfterSec,
      minuteCount: list.length,
    };
  }
  list.push(nowMs);
  icalFeedIpStore.set(key, list);
  return {
    allowed: true,
    retryAfterSec: 0,
    minuteCount: list.length,
  };
}

export function checkIcalFeedInvalidTokenLimit(
  ip: string,
  nowMs = Date.now(),
): {
  allowed: boolean;
  retryAfterSec: number;
  failureCount: number;
} {
  const key = ip || 'unknown';
  const list = (icalInvalidTokenStore.get(key) ?? []).filter(
    (ts) => ts > nowMs - ICAL_FEED_INVALID_WINDOW_MS,
  );
  if (list.length >= ICAL_FEED_INVALID_LIMIT_PER_WINDOW) {
    const retryAfterSec = Math.max(
      1,
      Math.ceil((list[0] + ICAL_FEED_INVALID_WINDOW_MS - nowMs) / 1000),
    );
    icalInvalidTokenStore.set(key, list);
    return {
      allowed: false,
      retryAfterSec,
      failureCount: list.length,
    };
  }
  icalInvalidTokenStore.set(key, list);
  return {
    allowed: true,
    retryAfterSec: 0,
    failureCount: list.length,
  };
}

export function recordIcalFeedInvalidTokenFailure(ip: string, nowMs = Date.now()): number {
  const key = ip || 'unknown';
  const list = (icalInvalidTokenStore.get(key) ?? []).filter(
    (ts) => ts > nowMs - ICAL_FEED_INVALID_WINDOW_MS,
  );
  list.push(nowMs);
  icalInvalidTokenStore.set(key, list);
  return list.length;
}

export function resetAllRateLimitStoresForTest(): void {
  ipRateStore.clear();
  registerIpRateStore.clear();
  resendEmailRateStore.clear();
  ipLoginFailureStore.clear();
  emailFailureStore.clear();
  icalFeedIpStore.clear();
  icalInvalidTokenStore.clear();
}
