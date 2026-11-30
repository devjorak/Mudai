import {useCallback, useEffect, useState} from 'react';
import {APP_VERSION} from '../services/supportService';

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
    const isStandalone =
      window.matchMedia('(display-mode: standalone)').matches ||
      (window.navigator as unknown as {standalone?: boolean}).standalone === true;
    setIsInstalled(isStandalone);

    const userAgent = window.navigator.userAgent.toLowerCase();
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

// Singleton Service Worker update controller wired directly to ./sw.js
interface SwUpdateSnapshot {
  needRefresh: boolean;
  offlineReady: boolean;
  checking: boolean;
  lastResult: 'idle' | 'up_to_date' | 'update_found' | 'offline';
}

let swSnapshot: SwUpdateSnapshot = {
  needRefresh: false,
  offlineReady: false,
  checking: false,
  lastResult: 'idle',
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

  // Periodic background check for future releases every 30 minutes
  window.setInterval(() => {
    if (navigator.onLine) {
      void registration.update().catch(() => {});
    }
  }, 30 * 60 * 1000);
}

function ensureSwRegistered() {
  if (swInitialized || typeof window === 'undefined' || !('serviceWorker' in navigator)) return;
  swInitialized = true;

  const host = window.location.hostname || '';
  if (
    host === 'localhost' ||
    host === '127.0.0.1' ||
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
      await new Promise((r) => setTimeout(r, 400));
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

  return {
    appVersion: APP_VERSION,
    needRefresh: snap.needRefresh,
    offlineReady: snap.offlineReady,
    checkingUpdate: snap.checking,
    lastResult: snap.lastResult,
    checkForAppUpdate,
    applyAppUpdate,
    dismissUpdate,
  };
}
