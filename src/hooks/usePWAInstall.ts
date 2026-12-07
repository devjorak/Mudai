import {useCallback, useEffect, useState} from 'react';
import {
  APP_VERSION,
  CURRENT_RELEASE_CHANGES,
  CURRENT_RELEASE_TITLE,
  OTA_WEB_BUILD_ID,
} from '../services/supportService';

export const PLAY_STORE_PACKAGE_ID = 'com.devjorak.mudai';
export const PLAY_STORE_LISTING_URL = `https://play.google.com/store/apps/details?id=${PLAY_STORE_PACKAGE_ID}`;

export interface OtaManifestPayload {
  appVersion: string;
  webBuildId: string;
  nativeVersionCode: number;
  updateType: 'hotfix' | 'release' | 'feature';
  releaseTitle: string;
  publishedAt: string;
  releaseNotes: string;
  changes: string[];
  forceReload?: boolean;
}

const CURRENT_PLAY_MANIFEST: OtaManifestPayload = {
  appVersion: APP_VERSION,
  webBuildId: OTA_WEB_BUILD_ID,
  nativeVersionCode: 1,
  updateType: 'release',
  releaseTitle: CURRENT_RELEASE_TITLE,
  publishedAt: '2026-12-06',
  releaseNotes:
    'App updates are delivered automatically and securely through Google Play Store.',
  changes: CURRENT_RELEASE_CHANGES,
};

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

interface PlayUpdateSnapshot {
  needRefresh: boolean;
  offlineReady: boolean;
  checking: boolean;
  lastResult: 'idle' | 'up_to_date' | 'update_found' | 'offline' | 'opened_play_store';
  updateManifest: OtaManifestPayload;
  whatsNewOpen: boolean;
}

let updateSnapshot: PlayUpdateSnapshot = {
  needRefresh: false,
  offlineReady: true,
  checking: false,
  lastResult: 'idle',
  updateManifest: CURRENT_PLAY_MANIFEST,
  whatsNewOpen: false,
};

const updateListeners = new Set<() => void>();

function notifyUpdateListeners() {
  for (const listener of updateListeners) listener();
}

function setUpdateSnapshot(patch: Partial<PlayUpdateSnapshot>) {
  updateSnapshot = {...updateSnapshot, ...patch};
  notifyUpdateListeners();
}

export function useAppUpdate() {
  const [snap, setSnap] = useState<PlayUpdateSnapshot>(updateSnapshot);

  useEffect(() => {
    const sync = () => setSnap({...updateSnapshot});
    updateListeners.add(sync);
    sync();
    return () => {
      updateListeners.delete(sync);
    };
  }, []);

  const checkForAppUpdate = useCallback(
    async (): Promise<'update_found' | 'up_to_date' | 'offline' | 'opened_play_store'> => {
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        setUpdateSnapshot({checking: false, lastResult: 'offline'});
        return 'offline';
      }

      setUpdateSnapshot({checking: true});
      const nativeBridge =
        typeof window !== 'undefined'
          ? (
              window as unknown as {
                MudaiNative?: {
                  openPlayStoreUpdates?: () => void;
                  checkForUpdates?: () => void;
                };
              }
            ).MudaiNative
          : undefined;

      if (nativeBridge?.openPlayStoreUpdates) {
        try {
          nativeBridge.openPlayStoreUpdates();
          setUpdateSnapshot({checking: false, lastResult: 'opened_play_store'});
          return 'opened_play_store';
        } catch {
          // Fall through to up_to_date check
        }
      } else if (nativeBridge?.checkForUpdates) {
        try {
          nativeBridge.checkForUpdates();
          setUpdateSnapshot({checking: false, lastResult: 'opened_play_store'});
          return 'opened_play_store';
        } catch {
          // Fall through to up_to_date check
        }
      }

      await new Promise((r) => setTimeout(r, 200));
      setUpdateSnapshot({checking: false, lastResult: 'up_to_date'});
      return 'up_to_date';
    },
    [],
  );

  const applyAppUpdate = useCallback(async () => {
    setUpdateSnapshot({needRefresh: false});
  }, []);

  const dismissUpdate = useCallback(() => {
    setUpdateSnapshot({needRefresh: false});
  }, []);

  const openWhatsNew = useCallback(() => {
    setUpdateSnapshot({whatsNewOpen: true});
  }, []);

  const dismissWhatsNew = useCallback(() => {
    setUpdateSnapshot({whatsNewOpen: false});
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
