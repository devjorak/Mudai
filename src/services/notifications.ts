export type NotificationSupportStatus = 'granted' | 'denied' | 'default' | 'unsupported';

interface NativeNotificationBridge {
  getNotificationPermission?: () => string;
  requestNotificationPermission?: () => void;
  openNotificationSettings?: () => void;
  showNativeNotification?: (title: string, body: string, tag: string) => boolean;
}

function getNativeNotificationBridge(): NativeNotificationBridge | undefined {
  if (typeof window === 'undefined') return undefined;
  return (window as unknown as {MudaiNative?: NativeNotificationBridge}).MudaiNative;
}

function normalizeStatus(raw: string | undefined): NotificationSupportStatus {
  if (raw === 'granted' || raw === 'denied' || raw === 'default') return raw;
  return 'unsupported';
}

export function isNativeAndroidNotificationSupported(): boolean {
  const bridge = getNativeNotificationBridge();
  return Boolean(bridge?.getNotificationPermission && bridge?.requestNotificationPermission);
}

export function getNotificationStatus(): NotificationSupportStatus {
  if (typeof window === 'undefined') return 'unsupported';
  const bridge = getNativeNotificationBridge();
  if (bridge?.getNotificationPermission) {
    try {
      return normalizeStatus(bridge.getNotificationPermission());
    } catch {
      return 'default';
    }
  }
  if (!('Notification' in window)) {
    return 'unsupported';
  }
  return Notification.permission;
}

export async function requestNotificationPermission(): Promise<NotificationSupportStatus> {
  if (typeof window === 'undefined') return 'unsupported';

  const bridge = getNativeNotificationBridge();
  if (bridge?.requestNotificationPermission) {
    const current = getNotificationStatus();
    if (current === 'granted') return 'granted';

    return new Promise<NotificationSupportStatus>((resolve) => {
      let settled = false;
      const finish = (status: NotificationSupportStatus) => {
        if (settled) return;
        settled = true;
        window.removeEventListener('mudai-notification-permission', onEvent);
        window.clearTimeout(timer);
        resolve(status);
      };

      const onEvent = (evt: Event) => {
        const detail = (evt as CustomEvent<{status?: string}>).detail;
        finish(normalizeStatus(detail?.status ?? getNotificationStatus()));
      };

      const timer = window.setTimeout(() => {
        finish(getNotificationStatus());
      }, 20_000);

      window.addEventListener('mudai-notification-permission', onEvent);
      try {
        bridge.requestNotificationPermission?.();
      } catch {
        finish(getNotificationStatus());
      }
    });
  }

  if (!('Notification' in window)) {
    return 'unsupported';
  }
  try {
    const result = await Notification.requestPermission();
    return result;
  } catch {
    return Notification.permission;
  }
}

export function openNativeNotificationSettings(): boolean {
  const bridge = getNativeNotificationBridge();
  if (bridge?.openNotificationSettings) {
    try {
      bridge.openNotificationSettings();
      return true;
    } catch {
      return false;
    }
  }
  return false;
}

export function dispatchChapterNotification(params: {
  seriesTitle: string;
  chapterNumber: string;
  chapterTitle: string;
}): boolean {
  if (typeof window === 'undefined') return false;

  const title = `New Chapter · ${params.seriesTitle}`;
  const body = `Chapter ${params.chapterNumber}: ${params.chapterTitle}`;
  const tag = `release-${params.seriesTitle}-${params.chapterNumber}`;

  const bridge = getNativeNotificationBridge();
  if (bridge?.showNativeNotification) {
    try {
      return Boolean(bridge.showNativeNotification(title, body, tag));
    } catch {
      return false;
    }
  }

  if (!('Notification' in window) || Notification.permission !== 'granted') {
    return false;
  }
  try {
    new Notification(title, {
      body,
      icon: './icon-192.png',
      badge: './icon-192.png',
      tag,
    });
    return true;
  } catch {
    return false;
  }
}
