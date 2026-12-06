import {useEffect, useState} from 'react';

export const SIMPLE_MODE_STORAGE_KEY = 'mudai_simple_mode_v1';
export const VISUAL_MODE_PROMPT_DONE_KEY = 'mudai_visual_mode_prompt_v1';

const listeners = new Set<(enabled: boolean) => void>();

function readStoredSimpleMode(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return localStorage.getItem(SIMPLE_MODE_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

let cachedSimpleMode: boolean = readStoredSimpleMode();

export function isAndroidStandaloneWebView(): boolean {
  if (typeof window === 'undefined') return false;
  const host = window.location?.hostname || '';
  const hasNativeBridge = Boolean((window as unknown as {MudaiNative?: unknown}).MudaiNative);
  const isAndroidUa = /android/i.test(navigator.userAgent || '');
  return host === 'appassets.androidplatform.net' || hasNativeBridge || isAndroidUa;
}

export function isMobileOrTouchDevice(): boolean {
  if (typeof window === 'undefined') return false;
  if (isAndroidStandaloneWebView()) return true;
  const coarse = window.matchMedia?.('(pointer: coarse)').matches ?? false;
  const narrow = window.innerWidth <= 900;
  const mobileUa = /android|iphone|ipad|ipod|mobile/i.test(navigator.userAgent || '');
  return coarse || mobileUa || narrow;
}

export function hasCompletedVisualModePrompt(): boolean {
  if (typeof window === 'undefined') return true;
  try {
    // If user already explicitly toggled Simple Mode before, respect that as completed
    if (localStorage.getItem(VISUAL_MODE_PROMPT_DONE_KEY) === '1') return true;
    if (localStorage.getItem(SIMPLE_MODE_STORAGE_KEY) !== null) return true;
    return false;
  } catch {
    return true;
  }
}

export function markVisualModePromptDone(): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(VISUAL_MODE_PROMPT_DONE_KEY, '1');
  } catch {
    // Ignore quota errors
  }
}

export function applyAppearanceClasses(simpleMode = cachedSimpleMode): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  root.classList.toggle('mudai-simple-mode', simpleMode);
  if (isAndroidStandaloneWebView()) {
    root.classList.add('mudai-android');
  }
}

// Apply immediately when module loads
applyAppearanceClasses(cachedSimpleMode);

export function getSimpleMode(): boolean {
  return cachedSimpleMode;
}

export function setSimpleMode(enabled: boolean): void {
  cachedSimpleMode = Boolean(enabled);
  try {
    localStorage.setItem(SIMPLE_MODE_STORAGE_KEY, cachedSimpleMode ? '1' : '0');
    localStorage.setItem(VISUAL_MODE_PROMPT_DONE_KEY, '1');
  } catch {
    // Ignore quota errors
  }
  applyAppearanceClasses(cachedSimpleMode);
  for (const listener of listeners) {
    listener(cachedSimpleMode);
  }
}

export function subscribeSimpleMode(listener: (enabled: boolean) => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useSimpleMode(): [boolean, (enabled: boolean) => void] {
  const [enabled, setEnabled] = useState<boolean>(cachedSimpleMode);

  useEffect(() => {
    setEnabled(cachedSimpleMode);
    return subscribeSimpleMode(setEnabled);
  }, []);

  return [enabled, setSimpleMode];
}
