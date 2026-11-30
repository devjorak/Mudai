import {useEffect, useState} from 'react';

export interface FeedbackPrefs {
  soundEnabled: boolean;
  hapticsEnabled: boolean;
}

export type FeedbackKind = 'tap' | 'nav' | 'toggleOn' | 'toggleOff' | 'success' | 'scrub';

const STORAGE_KEY = 'mudai_feedback_prefs_v1';

const DEFAULT_PREFS: FeedbackPrefs = {
  soundEnabled: true,
  hapticsEnabled: true,
};

let cachedPrefs: FeedbackPrefs = loadPrefs();
const listeners = new Set<() => void>();
let audioCtx: AudioContext | null = null;
let lastFeedbackTs = 0;
let lastScrubTs = 0;
let iosHapticLabel: HTMLLabelElement | null = null;

function loadPrefs(): FeedbackPrefs {
  if (typeof window === 'undefined') return DEFAULT_PREFS;
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_PREFS;
    const parsed = JSON.parse(raw) as Partial<FeedbackPrefs>;
    return {
      soundEnabled: parsed.soundEnabled !== false,
      hapticsEnabled: parsed.hapticsEnabled !== false,
    };
  } catch {
    return DEFAULT_PREFS;
  }
}

export function getFeedbackPrefs(): FeedbackPrefs {
  return cachedPrefs;
}

export function updateFeedbackPrefs(patch: Partial<FeedbackPrefs>): FeedbackPrefs {
  cachedPrefs = {...cachedPrefs, ...patch};
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(cachedPrefs));
  } catch {
    // Ignore quota errors
  }
  for (const fn of listeners) fn();
  return cachedPrefs;
}

export function useFeedbackPrefs() {
  const [prefs, setPrefs] = useState<FeedbackPrefs>(cachedPrefs);

  useEffect(() => {
    const sync = () => setPrefs({...cachedPrefs});
    listeners.add(sync);
    sync();
    return () => {
      listeners.delete(sync);
    };
  }, []);

  return {
    soundEnabled: prefs.soundEnabled,
    hapticsEnabled: prefs.hapticsEnabled,
    setSoundEnabled: (enabled: boolean) => {
      updateFeedbackPrefs({soundEnabled: enabled});
      if (enabled) playGlassSound('toggleOn');
    },
    setHapticsEnabled: (enabled: boolean) => {
      updateFeedbackPrefs({hapticsEnabled: enabled});
      if (enabled) triggerHaptic('nav');
    },
  };
}

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  try {
    const Ctor =
      window.AudioContext ||
      (window as unknown as {webkitAudioContext?: typeof AudioContext}).webkitAudioContext;
    if (!Ctor) return null;
    if (!audioCtx) {
      audioCtx = new Ctor();
    }
    if (audioCtx.state === 'suspended') {
      void audioCtx.resume().catch(() => {});
    }
    return audioCtx;
  } catch {
    return null;
  }
}

// Synthesized crystalline Apple Liquid Glass tactile sound effects (zero external audio deps)
export function playGlassSound(kind: FeedbackKind = 'tap'): void {
  if (!cachedPrefs.soundEnabled) return;
  const ctx = getAudioContext();
  if (!ctx) return;

  try {
    const now = ctx.currentTime;
    const master = ctx.createGain();
    master.connect(ctx.destination);

    if (kind === 'nav') {
      // Soft two-tone liquid glass droplet chime
      master.gain.setValueAtTime(0.0001, now);
      master.gain.exponentialRampToValueAtTime(0.065, now + 0.008);
      master.gain.exponentialRampToValueAtTime(0.0001, now + 0.14);

      const osc1 = ctx.createOscillator();
      osc1.type = 'sine';
      osc1.frequency.setValueAtTime(520, now);
      osc1.frequency.exponentialRampToValueAtTime(790, now + 0.075);

      const osc2 = ctx.createOscillator();
      osc2.type = 'triangle';
      osc2.frequency.setValueAtTime(1040, now);
      osc2.frequency.exponentialRampToValueAtTime(1320, now + 0.09);

      const g2 = ctx.createGain();
      g2.gain.setValueAtTime(0.28, now);

      osc1.connect(master);
      osc2.connect(g2);
      g2.connect(master);

      osc1.start(now);
      osc2.start(now);
      osc1.stop(now + 0.15);
      osc2.stop(now + 0.15);
      return;
    }

    if (kind === 'toggleOn' || kind === 'toggleOff') {
      master.gain.setValueAtTime(0.0001, now);
      master.gain.exponentialRampToValueAtTime(0.055, now + 0.006);
      master.gain.exponentialRampToValueAtTime(0.0001, now + 0.085);

      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(kind === 'toggleOn' ? 560 : 720, now);
      osc.frequency.exponentialRampToValueAtTime(kind === 'toggleOn' ? 880 : 470, now + 0.07);
      osc.connect(master);
      osc.start(now);
      osc.stop(now + 0.09);
      return;
    }

    if (kind === 'success') {
      const notes = [660, 880, 1175];
      notes.forEach((freq, idx) => {
        const start = now + idx * 0.042;
        const g = ctx.createGain();
        g.gain.setValueAtTime(0.0001, start);
        g.gain.exponentialRampToValueAtTime(0.045, start + 0.008);
        g.gain.exponentialRampToValueAtTime(0.0001, start + 0.16);
        g.connect(ctx.destination);

        const osc = ctx.createOscillator();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq, start);
        osc.connect(g);
        osc.start(start);
        osc.stop(start + 0.17);
      });
      return;
    }

    if (kind === 'scrub') {
      // Micro glass tick for sliders & vertical scroller
      master.gain.setValueAtTime(0.0001, now);
      master.gain.exponentialRampToValueAtTime(0.025, now + 0.003);
      master.gain.exponentialRampToValueAtTime(0.0001, now + 0.028);

      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(1180, now);
      osc.frequency.exponentialRampToValueAtTime(760, now + 0.024);
      osc.connect(master);
      osc.start(now);
      osc.stop(now + 0.03);
      return;
    }

    // Default crisp tactile glass click ('tap')
    master.gain.setValueAtTime(0.0001, now);
    master.gain.exponentialRampToValueAtTime(0.045, now + 0.004);
    master.gain.exponentialRampToValueAtTime(0.0001, now + 0.048);

    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(840, now);
    osc.frequency.exponentialRampToValueAtTime(520, now + 0.04);
    osc.connect(master);
    osc.start(now);
    osc.stop(now + 0.052);
  } catch {
    // Never block UI on audio errors
  }
}

// Hidden iOS Safari 17.4+/18+ native Taptic Engine switch trigger (fires real iPhone haptic feedback)
function ensureIOSHapticTrigger(): HTMLLabelElement | null {
  if (typeof document === 'undefined') return null;
  if (iosHapticLabel && document.body.contains(iosHapticLabel)) {
    return iosHapticLabel;
  }
  try {
    const label = document.createElement('label');
    label.setAttribute('aria-hidden', 'true');
    label.style.position = 'fixed';
    label.style.left = '-9999px';
    label.style.top = '-9999px';
    label.style.opacity = '0';
    label.style.pointerEvents = 'none';

    const input = document.createElement('input');
    input.type = 'checkbox';
    input.setAttribute('switch', '');
    input.tabIndex = -1;

    label.appendChild(input);
    document.body.appendChild(label);
    iosHapticLabel = label;
    return label;
  } catch {
    return null;
  }
}

export function triggerHaptic(kind: FeedbackKind = 'tap'): void {
  if (!cachedPrefs.hapticsEnabled || typeof window === 'undefined') return;
  try {
    // 1. Android & standard Vibration API
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      const pattern =
        kind === 'nav'
          ? 14
          : kind === 'success'
            ? [10, 26, 14]
            : kind === 'scrub'
              ? 5
              : 9;
      navigator.vibrate(pattern);
      return;
    }

    // 2. iPhone / iOS Safari native Taptic Engine fallback via HTML switch control
    const ua = navigator.userAgent.toLowerCase();
    const isIOSDevice =
      /iphone|ipad|ipod/.test(ua) ||
      (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    if (isIOSDevice) {
      const label = ensureIOSHapticTrigger();
      label?.click();
    }
  } catch {
    // Ignore unsupported platform haptic errors
  }
}

export function triggerFeedback(kind: FeedbackKind = 'tap'): void {
  const now = performance.now();
  if (kind === 'scrub') {
    if (now - lastScrubTs < 65) return;
    lastScrubTs = now;
    playGlassSound('scrub');
    triggerHaptic('scrub');
    return;
  }

  // Deduplicate rapid double-triggers on the same tap (e.g. explicit nav handler + global listener)
  if (now - lastFeedbackTs < 45) return;
  lastFeedbackTs = now;
  playGlassSound(kind);
  triggerHaptic(kind);
}
