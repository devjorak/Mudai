import {useCallback, useEffect, useState} from 'react';
import {
  APP_VERSION,
  CURRENT_RELEASE_CHANGES,
  CURRENT_RELEASE_TITLE,
  OTA_WEB_BUILD_ID,
} from '../services/supportService';

export interface OtaManifestPayload {
  appVersion: string;
  webBuildId: string;
  nativeVersionCode: number;
  updateType: 'hotfix' | 'release' | 'feature';
  releaseTitle: string;
  publishedAt: string;
  apkDownloadUrl?: string;
  releaseNotes: string;
  changes: string[];
  forceReload?: boolean;
}

const LAST_SEEN_BUILD_KEY = 'mudai_last_seen_build_v1';

const FALLBACK_CURRENT_MANIFEST: OtaManifestPayload = {
  appVersion: APP_VERSION,
  webBuildId: OTA_WEB_BUILD_ID,
  nativeVersionCode: 2,
  updateType: 'release',
  releaseTitle: CURRENT_RELEASE_TITLE,
  publishedAt: '2026-12-01',
  releaseNotes:
    'Standalone PWA and Android Studio build with clean extension repositories, offline caching, and zero external repo links.',
  changes: CURRENT_RELEASE_CHANGES,
};

function normalizeManifest(raw: Record<string, unknown>): OtaManifestPayload {
  const rawType = String(raw.updateType || 'release').toLowerCase();
  const updateType: OtaManifestPayload['updateType'] =
    rawType === 'hotfix' ? 'hotfix' : rawType === 'feature' ? 'feature' : 'release';
  const rawChanges = Array.isArray(raw.changes)
    ? raw.changes.filter((c): c is string => typeof c === 'string' && c.trim().length > 0)
    : [];
  return {
    appVersion: String(raw.appVersion || APP_VERSION),
    webBuildId: String(raw.webBuildId || OTA_WEB_BUILD_ID),
    nativeVersionCode: Number(raw.nativeVersionCode || 1),
    updateType,
    releaseTitle: String(raw.releaseTitle || `Mudai v${raw.appVersion || APP_VERSION}`),
    publishedAt: String(raw.publishedAt || ''),
    apkDownloadUrl: typeof raw.apkDownloadUrl === 'string' ? raw.apkDownloadUrl : undefined,
    releaseNotes: String(raw.releaseNotes || 'A new Mudai update is ready to install.'),
    changes: rawChanges.length > 0 ? rawChanges : CURRENT_RELEASE_CHANGES,
    forceReload: Boolean(raw.forceReload),
  };
}

async function fetchRemoteOtaManifest(): Promise<{
  hasUpdate: boolean;
  manifest: OtaManifestPayload | null;
}> {
  if (typeof window === 'undefined' || !navigator.onLine) {
    return {hasUpdate: false, manifest: null};
  }
  try {
    const res = await fetch(`./ota-manifest.json?t=${Date.now()}`, {
      cache: 'no-store',
    });
    if (!res.ok) return {hasUpdate: false, manifest: null};
    const raw = (await res.json()) as Record<string, unknown>;
    const manifest = normalizeManifest(raw);
    const hasUpdate = Boolean(manifest.webBuildId && manifest.webBuildId !== OTA_WEB_BUILD_ID);
    return {hasUpdate, manifest};
  } catch {
    return {hasUpdate: false, manifest: null};
  }
}

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{outcome: 'accepted' | 'dismissed'; platform: string}>;
}

export function usePWAInstall() {
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [isInstalled, setIsInstalled] = useState(false);
  const [isIOS, setIsIOS] = useState(false);
  const [isAndroid, setIsAndroid] = useState(false);

  useEffect(() => {
    const userAgent = window.navigator.userAgent.toLowerCase();
    const isNativeAndroidApp =
      Boolean((window as unknown as {MudaiNative?: unknown}).MudaiNative) ||
      userAgent.includes('mudaiandroid') ||
      window.location.hostname === 'appassets.androidplatform.net';

    const isStandalone =
      isNativeAndroidApp ||
      window.matchMedia('(display-mode: standalone)').matches ||
      (window.navigator as unknown as {standalone?: boolean}).standalone === true;
    setIsInstalled(isStandalone);

    setIsIOS(/iphone|ipad|ipod/.test(userAgent));
    setIsAndroid(/android/.test(userAgent));

    const handleBeforeInstallPrompt = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e as BeforeInstallPromptEvent);
    };

    const handleAppInstalled = () => {
      setIsInstalled(true);
      setDeferredPrompt(null);
    };

    window.addEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
    window.addEventListener('appinstalled', handleAppInstalled);

    return () => {
      window.removeEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
      window.removeEventListener('appinstalled', handleAppInstalled);
    };
  }, []);

  const install = async () => {
    if (!deferredPrompt) return false;
    await deferredPrompt.prompt();
    const {outcome} = await deferredPrompt.userChoice;
    if (outcome === 'accepted') {
      setIsInstalled(true);
      setDeferredPrompt(null);
      return true;
    }
    return false;
  };

  return {
    isInstallable: Boolean(deferredPrompt),
    isInstalled,
    isIOS,
    isAndroid,
    install,
  };
}

export function useOnlineStatus() {
  const [isOnline, setIsOnline] = useState(
    typeof navigator !== 'undefined' ? navigator.onLine : true,
  );

  useEffect(() => {
    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  return isOnline;
}

// Singleton Service Worker + OTA Manifest online push-update & hotfix changelog controller
interface SwUpdateSnapshot {
  needRefresh: boolean;
  offlineReady: boolean;
  checking: boolean;
  lastResult: 'idle' | 'up_to_date' | 'update_found' | 'offline';
  updateManifest: OtaManifestPayload;
  whatsNewOpen: boolean;
}

let swSnapshot: SwUpdateSnapshot = {
  needRefresh: false,
  offlineReady: false,
  checking: false,
  lastResult: 'idle',
  updateManifest: FALLBACK_CURRENT_MANIFEST,
  whatsNewOpen: false,
};

let swInitialized = false;
let swRegistration: ServiceWorkerRegistration | null = null;
const swListeners = new Set<() => void>();

function notifySwListeners() {
  for (const listener of swListeners) listener();
}

function updateSwSnapshot(patch: Partial<SwUpdateSnapshot>) {
  swSnapshot = {...swSnapshot, ...patch};
  notifySwListeners();
}

function attachRegistrationListeners(registration: ServiceWorkerRegistration) {
  swRegistration = registration;

  if (registration.waiting && navigator.serviceWorker.controller) {
    updateSwSnapshot({needRefresh: true, checking: false, lastResult: 'update_found'});
  }

  registration.addEventListener('updatefound', () => {
    const installing = registration.installing;
    if (!installing) return;
    installing.addEventListener('statechange', () => {
      if (installing.state === 'installed') {
        if (navigator.serviceWorker.controller) {
          updateSwSnapshot({needRefresh: true, checking: false, lastResult: 'update_found'});
        } else {
          updateSwSnapshot({offlineReady: true});
        }
      }
    });
  });

  // Periodic background check for online push updates & hotfixes every 15 minutes
  window.setInterval(() => {
    if (navigator.onLine) {
      void registration.update().catch(() => {});
      void fetchRemoteOtaManifest().then(({hasUpdate, manifest}) => {
        if (manifest) {
          updateSwSnapshot({
            updateManifest: manifest,
            ...(hasUpdate ? {needRefresh: true, checking: false, lastResult: 'update_found'} : {}),
          });
        }
      });
    }
  }, 15 * 60 * 1000);
}

function ensureSwRegistered() {
  if (swInitialized || typeof window === 'undefined') return;
  swInitialized = true;

  // Detect if user just booted into a newly applied hotfix/push update so we can show "What Changed"
  try {
    const prevBuild = localStorage.getItem(LAST_SEEN_BUILD_KEY);
    if (!prevBuild) {
      // Brand new install — record current build silently without nagging
      localStorage.setItem(LAST_SEEN_BUILD_KEY, OTA_WEB_BUILD_ID);
    } else if (prevBuild !== OTA_WEB_BUILD_ID) {
      localStorage.setItem(LAST_SEEN_BUILD_KEY, OTA_WEB_BUILD_ID);
      updateSwSnapshot({whatsNewOpen: true});
    }
  } catch {
    // Ignore storage errors
  }

  // Fetch OTA manifest on initial boot (works in Android WebView & Desktop PWA)
  void fetchRemoteOtaManifest().then(({hasUpdate, manifest}) => {
    if (manifest) {
      updateSwSnapshot({
        updateManifest: manifest,
        ...(hasUpdate ? {needRefresh: true, checking: false, lastResult: 'update_found'} : {}),
      });
    }
  });

  if (!('serviceWorker' in navigator)) return;

  const host = window.location.hostname || '';
  if (
    host === 'localhost' ||
    host === '127.0.0.1' ||
    host === 'appassets.androidplatform.net' ||
    host.startsWith('ais-dev-') ||
    host.startsWith('ais-pre-')
  ) {
    return;
  }

  void navigator.serviceWorker
    .register('./sw.js')
    .then((registration) => {
      attachRegistrationListeners(registration);
    })
    .catch(() => {
      // Graceful no-op in restricted browsing contexts
    });
}

export function useAppUpdate() {
  const [snap, setSnap] = useState<SwUpdateSnapshot>(swSnapshot);

  useEffect(() => {
    ensureSwRegistered();
    const sync = () => setSnap({...swSnapshot});
    swListeners.add(sync);
    sync();
    return () => {
      swListeners.delete(sync);
    };
  }, []);

  const checkForAppUpdate = useCallback(async (): Promise<'update_found' | 'up_to_date' | 'offline'> => {
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      updateSwSnapshot({checking: false, lastResult: 'offline'});
      return 'offline';
    }
    updateSwSnapshot({checking: true});
    try {
      const {hasUpdate, manifest} = await fetchRemoteOtaManifest();
      if (manifest) {
        updateSwSnapshot({updateManifest: manifest});
      }
      if (hasUpdate) {
        updateSwSnapshot({needRefresh: true, checking: false, lastResult: 'update_found'});
        return 'update_found';
      }

      const reg =
        swRegistration ||
        ('serviceWorker' in navigator ? await navigator.serviceWorker.getRegistration() : null);
      if (reg) {
        await reg.update();
        if (reg.waiting) {
          updateSwSnapshot({needRefresh: true, checking: false, lastResult: 'update_found'});
          return 'update_found';
        }
      }
      await new Promise((r) => setTimeout(r, 300));
      if (swSnapshot.needRefresh) {
        updateSwSnapshot({checking: false, lastResult: 'update_found'});
        return 'update_found';
      }
      updateSwSnapshot({checking: false, lastResult: 'up_to_date'});
      return 'up_to_date';
    } catch {
      updateSwSnapshot({checking: false, lastResult: 'up_to_date'});
      return 'up_to_date';
    }
  }, []);

  const applyAppUpdate = useCallback(async () => {
    try {
      const nativeBridge = (window as unknown as {MudaiNative?: {clearCacheAndReload?: () => void}})
        .MudaiNative;
      if (nativeBridge?.clearCacheAndReload) {
        nativeBridge.clearCacheAndReload();
        return;
      }

      const reg =
        swRegistration ||
        ('serviceWorker' in navigator ? await navigator.serviceWorker.getRegistration() : null);
      if (reg?.waiting) {
        reg.waiting.postMessage({type: 'SKIP_WAITING'});
        await new Promise((r) => setTimeout(r, 180));
      }
    } catch {
      // Fall through to reload
    }
    window.location.reload();
  }, []);

  const dismissUpdate = useCallback(() => {
    updateSwSnapshot({needRefresh: false});
  }, []);

  const openWhatsNew = useCallback(() => {
    updateSwSnapshot({whatsNewOpen: true});
  }, []);

  const dismissWhatsNew = useCallback(() => {
    updateSwSnapshot({whatsNewOpen: false});
  }, []);

  return {
    appVersion: APP_VERSION,
    needRefresh: snap.needRefresh,
    offlineReady: snap.offlineReady,
    checkingUpdate: snap.checking,
    lastResult: snap.lastResult,
    updateManifest: snap.updateManifest,
    whatsNewOpen: snap.whatsNewOpen,
    checkForAppUpdate,
    applyAppUpdate,
    dismissUpdate,
    openWhatsNew,
    dismissWhatsNew,
  };
}
