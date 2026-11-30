export type NotificationSupportStatus = 'granted' | 'denied' | 'default' | 'unsupported';

export function getNotificationStatus(): NotificationSupportStatus {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return 'unsupported';
  }
  return Notification.permission;
}

export async function requestNotificationPermission(): Promise<NotificationSupportStatus> {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return 'unsupported';
  }
  try {
    const result = await Notification.requestPermission();
    return result;
  } catch {
    return Notification.permission;
  }
}

export function dispatchChapterNotification(params: {
  seriesTitle: string;
  chapterNumber: string;
  chapterTitle: string;
}): boolean {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return false;
  }
  if (Notification.permission !== 'granted') {
    return false;
  }
  try {
    new Notification(`New Chapter · ${params.seriesTitle}`, {
      body: `Chapter ${params.chapterNumber}: ${params.chapterTitle}`,
      icon: '/pwa-192x192.png',
      badge: '/pwa-192x192.png',
      tag: `release-${params.seriesTitle}-${params.chapterNumber}`,
    });
    return true;
  } catch {
    return false;
  }
}
