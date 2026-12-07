interface MudaiNativeAdsBridge {
  setAdFreeStatus?: (adFree: boolean) => void;
  setAdPolicy?: (adFree: boolean, isGuest: boolean) => void;
  onChapterCompleted?: () => void;
}

function getNativeAdsBridge(): MudaiNativeAdsBridge | null {
  if (typeof window === 'undefined') return null;
  return (window as unknown as {MudaiNative?: MudaiNativeAdsBridge}).MudaiNative || null;
}

export function syncNativeAdPolicy(isAdFree: boolean, isGuest: boolean): void {
  try {
    const bridge = getNativeAdsBridge();
    if (!bridge) return;
    if (bridge.setAdPolicy) {
      bridge.setAdPolicy(Boolean(isAdFree), Boolean(isGuest));
    } else {
      bridge.setAdFreeStatus?.(Boolean(isAdFree));
    }
  } catch {
    // Ignore outside Android standalone app
  }
}

export function syncNativeAdFreeStatus(isAdFree: boolean): void {
  try {
    getNativeAdsBridge()?.setAdFreeStatus?.(Boolean(isAdFree));
  } catch {
    // Ignore outside Android standalone app
  }
}

export interface AdCapReachedDetail {
  shown: number;
  cap: number;
  isGuest: boolean;
}

export function subscribeNativeAdCapReached(
  listener: (detail: AdCapReachedDetail) => void,
): () => void {
  if (typeof window === 'undefined') return () => {};
  const handler = (event: Event) => {
    const detail = (event as CustomEvent<AdCapReachedDetail>).detail;
    if (!detail || typeof detail.cap !== 'number') return;
    listener(detail);
  };
  window.addEventListener('mudai-ad-cap-reached', handler as EventListener);
  return () => window.removeEventListener('mudai-ad-cap-reached', handler as EventListener);
}

export function notifyNativeChapterCompleted(): void {
  try {
    getNativeAdsBridge()?.onChapterCompleted?.();
  } catch {
    // Ignore outside Android standalone app
  }
}
