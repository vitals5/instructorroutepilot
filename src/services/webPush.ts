import { isElectronEnvironment } from './routing';
import { ensureServiceWorkerRegistration } from './pwa';

export interface BrowserPushSubscriptionPayload {
  endpoint: string;
  keys: {
    p256dh: string;
    auth: string;
  };
  deviceLabel: string;
}

export interface CalendarDeepLinkTarget {
  date: string | null;
  rideId: string | null;
  openGapFiller: boolean;
  instructorId: string | null;
}

export interface PlannerDeepLinkTarget {
  isPlanner: boolean;
  jobId: string | null;
  instructorId: string | null;
}

/**
 * Converts a URL-safe base64 VAPID public key string into a Uint8Array for PushManager.subscribe.
 */
export function urlBase64ToUint8Array(base64String: string): Uint8Array<ArrayBuffer> {
  const clean = base64String.trim();
  const padding = '='.repeat((4 - (clean.length % 4)) % 4);
  const base64 = (clean + padding).replace(/-/g, '+').replace(/_/g, '/');
  const raw = atob(base64);
  const buffer = new ArrayBuffer(raw.length);
  const output = new Uint8Array(buffer);
  for (let i = 0; i < raw.length; i += 1) {
    output[i] = raw.charCodeAt(i);
  }
  return output;
}

/**
 * Encodes an ArrayBuffer (p256dh/auth key from PushSubscription.getKey) into URL-safe or standard base64.
 */
function arrayBufferToBase64(buf: ArrayBuffer | null): string {
  if (!buf) return '';
  const bytes = new Uint8Array(buf);
  let bin = '';
  for (let i = 0; i < bytes.byteLength; i += 1) {
    bin += String.fromCharCode(bytes[i]);
  }
  return btoa(bin);
}

/**
 * Derives a compact human-readable device name for the push subscription overview list.
 */
export function detectCurrentDeviceLabel(
  userAgent: string = typeof navigator !== 'undefined' ? navigator.userAgent : '',
): string {
  const ua = (userAgent || '').trim();
  if (!ua) return 'Browser-Gerät';

  let os = '';
  if (/Android/i.test(ua)) os = 'Android';
  else if (/iPhone|iPad|iPod/i.test(ua)) os = 'iOS';
  else if (/Windows/i.test(ua)) os = 'Windows';
  else if (/Macintosh|Mac OS X/i.test(ua)) os = 'macOS';
  else if (/Linux/i.test(ua)) os = 'Linux';

  let browser = '';
  if (/EdgA?|Edge/i.test(ua)) browser = 'Edge';
  else if (/FxiOS|Firefox/i.test(ua)) browser = 'Firefox';
  else if (/OPR|Opera/i.test(ua)) browser = 'Opera';
  else if (/CriOS|Chrome/i.test(ua)) browser = 'Chrome';
  else if (/Safari/i.test(ua)) browser = 'Safari';

  if (browser && os) return `${browser} auf ${os}`;
  if (browser) return browser;
  if (os) return `Browser (${os})`;
  return 'Browser-Gerät';
}

/**
 * Parses calendar deep-link parameters from location hash or push click targetHash.
 */
export function parseCalendarDeepLinkHash(hash: string): CalendarDeepLinkTarget {
  const clean = (hash || '').trim();
  if (!clean.includes('/calendar')) {
    return { date: null, rideId: null, openGapFiller: false, instructorId: null };
  }
  const qIdx = clean.indexOf('?');
  if (qIdx < 0) {
    return { date: null, rideId: null, openGapFiller: false, instructorId: null };
  }
  const params = new URLSearchParams(clean.slice(qIdx + 1));
  const rawDate = params.get('date')?.trim() ?? '';
  const date = /^\d{4}-\d{2}-\d{2}$/.test(rawDate) ? rawDate : null;
  const rideId = params.get('rideId')?.trim() || null;
  const openGapFiller = params.get('gapFiller') === '1' || params.get('gapFiller') === 'true';
  const instructorId = params.get('instructorId')?.trim() || null;
  return { date, rideId, openGapFiller, instructorId };
}

/**
 * Parses AI planner deep-link parameters from location hash or push click targetHash.
 */
export function parsePlannerDeepLinkHash(hash: string): PlannerDeepLinkTarget {
  const clean = (hash || '').trim();
  if (!clean.includes('/planner')) {
    return { isPlanner: false, jobId: null, instructorId: null };
  }
  const qIdx = clean.indexOf('?');
  if (qIdx < 0) {
    return { isPlanner: true, jobId: null, instructorId: null };
  }
  const params = new URLSearchParams(clean.slice(qIdx + 1));
  const jobId = params.get('jobId')?.trim() || null;
  const instructorId = params.get('instructorId')?.trim() || null;
  return { isPlanner: true, jobId, instructorId };
}

export function isWebPushSupported(): boolean {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') {
    return false;
  }
  if (isElectronEnvironment()) {
    return false;
  }
  return (
    'Notification' in window &&
    'serviceWorker' in navigator &&
    'PushManager' in window
  );
}

export function getNotificationPermissionState(): NotificationPermission | 'unsupported' {
  if (!isWebPushSupported()) return 'unsupported';
  return Notification.permission;
}

export async function getCurrentBrowserPushSubscription(): Promise<PushSubscription | null> {
  if (!isWebPushSupported()) return null;
  const reg = await ensureServiceWorkerRegistration();
  if (!reg?.pushManager) return null;
  return reg.pushManager.getSubscription();
}

export async function subscribeBrowserPush(
  vapidPublicKey: string,
): Promise<BrowserPushSubscriptionPayload> {
  if (!isWebPushSupported()) {
    throw new Error('Web-Push wird in diesem Browser bzw. Kontext nicht unterstützt.');
  }

  let permission = Notification.permission;
  if (permission === 'default') {
    permission = await Notification.requestPermission();
  }
  if (permission !== 'granted') {
    throw new Error(
      permission === 'denied'
        ? 'Benachrichtigungen wurden im Browser blockiert. Bitte in den Website-Einstellungen freigeben.'
        : 'Benachrichtigungs-Berechtigung wurde nicht erteilt.',
    );
  }

  const reg = await ensureServiceWorkerRegistration();
  if (!reg?.pushManager) {
    throw new Error(
      'Service Worker ist noch nicht aktiv. Bitte Seite im HTTPS-Browser neu laden (nicht im Dev-Modus).',
    );
  }

  const appServerKey = urlBase64ToUint8Array(vapidPublicKey);
  let sub = await reg.pushManager.getSubscription();
  if (!sub) {
    sub = await reg.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: appServerKey,
    });
  }

  const json = sub.toJSON();
  const p256dh = json.keys?.p256dh || arrayBufferToBase64(sub.getKey('p256dh'));
  const auth = json.keys?.auth || arrayBufferToBase64(sub.getKey('auth'));
  if (!sub.endpoint || !p256dh || !auth) {
    throw new Error('Browser hat keine vollständigen Push-Schlüssel geliefert.');
  }

  return {
    endpoint: sub.endpoint,
    keys: { p256dh, auth },
    deviceLabel: detectCurrentDeviceLabel(),
  };
}

export async function unsubscribeBrowserPush(): Promise<string | null> {
  if (!isWebPushSupported()) return null;
  const sub = await getCurrentBrowserPushSubscription();
  if (!sub) return null;
  const endpoint = sub.endpoint;
  try {
    await sub.unsubscribe();
  } catch {
    // non-fatal; still let backend remove endpoint
  }
  return endpoint;
}
