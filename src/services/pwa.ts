export interface BeforeInstallPromptEvent extends Event {
  readonly platforms: string[];
  readonly userChoice: Promise<{
    outcome: 'accepted' | 'dismissed';
    platform: string;
  }>;
  prompt: () => Promise<void>;
}

export interface PwaState {
  isStandalone: boolean;
  isInstalled: boolean;
  isIosDevice: boolean;
  canPromptInstall: boolean;
  hasUpdate: boolean;
  isServiceWorkerSupported: boolean;
  isServiceWorkerRegistered: boolean;
}

export interface ShouldRegisterServiceWorkerOptions {
  isDev: boolean;
  isElectron: boolean;
  protocol: string;
  hostname: string;
  hasServiceWorkerApi: boolean;
}

export interface StandaloneCheckWindow {
  matchMedia?: (query: string) => { matches: boolean };
  navigator?: { standalone?: boolean };
}

const UPDATE_CHECK_INTERVAL_MS = 60_000;

export function isStandaloneDisplayMode(
  win: StandaloneCheckWindow | undefined = typeof window !== 'undefined'
    ? (window as unknown as StandaloneCheckWindow)
    : undefined,
): boolean {
  if (!win) return false;
  const matchesStandaloneMedia =
    typeof win.matchMedia === 'function' &&
    Boolean(win.matchMedia('(display-mode: standalone)')?.matches);
  const iosStandalone = Boolean(win.navigator?.standalone);
  return matchesStandaloneMedia || iosStandalone;
}

export function detectIosDevice(userAgent: string, maxTouchPoints = 0): boolean {
  if (!userAgent) return false;
  if (/iPhone|iPad|iPod/i.test(userAgent)) {
    return true;
  }
  return /Macintosh/i.test(userAgent) && maxTouchPoints > 1;
}

export function shouldRegisterServiceWorker(
  options: ShouldRegisterServiceWorkerOptions,
): boolean {
  if (options.isDev || options.isElectron || !options.hasServiceWorkerApi) {
    return false;
  }
  if (options.protocol === 'file:') {
    return false;
  }
  if (options.protocol === 'https:') {
    return true;
  }
  if (options.protocol === 'http:') {
    return (
      options.hostname === 'localhost' ||
      options.hostname === '127.0.0.1' ||
      options.hostname === '[::1]' ||
      options.hostname === '::1'
    );
  }
  return false;
}

export function resolveServiceWorkerUrls(baseUrl: string): {
  scriptUrl: string;
  scope: string;
} {
  const trimmed = baseUrl.trim();
  if (!trimmed || trimmed === '.' || trimmed === './') {
    return { scriptUrl: './sw.js', scope: './' };
  }
  const normalizedScope = trimmed.endsWith('/') ? trimmed : `${trimmed}/`;
  return {
    scriptUrl: `${normalizedScope}sw.js`,
    scope: normalizedScope,
  };
}

let pwaState: PwaState = {
  isStandalone: false,
  isInstalled: false,
  isIosDevice: false,
  canPromptInstall: false,
  hasUpdate: false,
  isServiceWorkerSupported: false,
  isServiceWorkerRegistered: false,
};

let initialized = false;
let deferredPrompt: BeforeInstallPromptEvent | null = null;
let activeRegistration: ServiceWorkerRegistration | null = null;
let lastUpdateCheckAt = 0;

const listeners = new Set<() => void>();

function updatePwaState(partial: Partial<PwaState>): void {
  const nextState: PwaState = { ...pwaState, ...partial };
  const changed = (Object.keys(nextState) as Array<keyof PwaState>).some(
    (key) => nextState[key] !== pwaState[key],
  );
  if (!changed) return;
  pwaState = nextState;
  for (const listener of listeners) {
    listener();
  }
}

export function getPwaState(): PwaState {
  return pwaState;
}

export function subscribePwaState(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

async function registerAndMonitorServiceWorker(): Promise<void> {
  try {
    const baseUrl =
      typeof import.meta !== 'undefined' && import.meta.env?.BASE_URL
        ? import.meta.env.BASE_URL
        : './';
    const { scriptUrl, scope } = resolveServiceWorkerUrls(baseUrl);
    let hadControllerAtRegister = Boolean(navigator.serviceWorker.controller);

    const registration = await navigator.serviceWorker.register(scriptUrl, { scope });
    activeRegistration = registration;
    lastUpdateCheckAt = Date.now();
    updatePwaState({ isServiceWorkerRegistered: true });

    if (registration.waiting && navigator.serviceWorker.controller) {
      updatePwaState({ hasUpdate: true });
    }

    registration.addEventListener('updatefound', () => {
      const installing = registration.installing;
      if (!installing) return;
      const isUpgrade = Boolean(navigator.serviceWorker.controller) && hadControllerAtRegister;
      installing.addEventListener('statechange', () => {
        if (
          isUpgrade &&
          (installing.state === 'installed' || installing.state === 'activated')
        ) {
          updatePwaState({ hasUpdate: true });
        }
      });
    });

    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (hadControllerAtRegister) {
        updatePwaState({ hasUpdate: true });
      } else {
        hadControllerAtRegister = true;
      }
    });

    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState !== 'visible' || !activeRegistration) {
        return;
      }
      const now = Date.now();
      if (now - lastUpdateCheckAt < UPDATE_CHECK_INTERVAL_MS) {
        return;
      }
      lastUpdateCheckAt = now;
      void activeRegistration.update().catch(() => undefined);
    });
  } catch {
    // Non-fatal
  }
}

export function initPwa(): void {
  if (initialized || typeof window === 'undefined') {
    return;
  }
  initialized = true;

  const isElectron = Boolean(window.irpElectron?.isElectron);
  const standalone = !isElectron && isStandaloneDisplayMode();
  const isIos =
    !isElectron &&
    detectIosDevice(
      window.navigator?.userAgent ?? '',
      window.navigator?.maxTouchPoints ?? 0,
    );
  const hasServiceWorkerApi =
    typeof navigator !== 'undefined' && 'serviceWorker' in navigator;

  updatePwaState({
    isStandalone: standalone,
    isInstalled: standalone,
    isIosDevice: isIos,
    isServiceWorkerSupported: !isElectron && hasServiceWorkerApi,
  });

  if (isElectron) {
    return;
  }

  window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault();
    deferredPrompt = event as BeforeInstallPromptEvent;
    updatePwaState({ canPromptInstall: true });
  });

  window.addEventListener('appinstalled', () => {
    deferredPrompt = null;
    updatePwaState({
      isInstalled: true,
      canPromptInstall: false,
    });
  });

  if (typeof window.matchMedia === 'function') {
    const mediaQuery = window.matchMedia('(display-mode: standalone)');
    const handleChange = (matches: boolean) => {
      updatePwaState({
        isStandalone: matches,
        isInstalled: matches || pwaState.isInstalled,
        canPromptInstall: matches ? false : pwaState.canPromptInstall,
      });
    };
    if (typeof mediaQuery.addEventListener === 'function') {
      mediaQuery.addEventListener('change', (ev) => handleChange(ev.matches));
    }
  }

  const shouldRegister = shouldRegisterServiceWorker({
    isDev: Boolean(typeof import.meta !== 'undefined' && import.meta.env?.DEV),
    isElectron,
    protocol: window.location.protocol,
    hostname: window.location.hostname,
    hasServiceWorkerApi,
  });

  if (shouldRegister) {
    void registerAndMonitorServiceWorker();
  }
}

export async function promptPwaInstall(): Promise<
  'accepted' | 'dismissed' | 'unavailable'
> {
  if (!deferredPrompt) {
    return 'unavailable';
  }
  const promptEvent = deferredPrompt;
  deferredPrompt = null;
  updatePwaState({ canPromptInstall: false });

  try {
    await promptEvent.prompt();
    const choice = await promptEvent.userChoice;
    if (choice.outcome === 'accepted') {
      updatePwaState({ isInstalled: true });
    }
    return choice.outcome;
  } catch {
    return 'dismissed';
  }
}

export function reloadForPwaUpdate(): void {
  if (activeRegistration?.waiting) {
    activeRegistration.waiting.postMessage({ type: 'SKIP_WAITING' });
  }
  if (typeof window !== 'undefined') {
    window.location.reload();
  }
}

/**
 * Returns the active Service Worker registration (registering on demand in HTTPS/localhost contexts).
 */
export async function ensureServiceWorkerRegistration(): Promise<ServiceWorkerRegistration | null> {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') {
    return null;
  }
  const isElectron = Boolean(window.irpElectron?.isElectron);
  const hasServiceWorkerApi = 'serviceWorker' in navigator;
  if (
    !shouldRegisterServiceWorker({
      isDev: Boolean(typeof import.meta !== 'undefined' && import.meta.env?.DEV),
      isElectron,
      protocol: window.location.protocol,
      hostname: window.location.hostname,
      hasServiceWorkerApi,
    })
  ) {
    return null;
  }

  if (activeRegistration) {
    return activeRegistration;
  }

  try {
    const baseUrl =
      typeof import.meta !== 'undefined' && import.meta.env?.BASE_URL
        ? import.meta.env.BASE_URL
        : './';
    const { scriptUrl, scope } = resolveServiceWorkerUrls(baseUrl);
    const existing = await navigator.serviceWorker.getRegistration(scope);
    if (existing) {
      activeRegistration = existing;
      updatePwaState({ isServiceWorkerRegistered: true });
      return existing;
    }
    const registered = await navigator.serviceWorker.register(scriptUrl, { scope });
    activeRegistration = registered;
    updatePwaState({ isServiceWorkerRegistered: true });
    await navigator.serviceWorker.ready;
    return registered;
  } catch {
    return null;
  }
}
