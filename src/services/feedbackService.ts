import {useEffect, useState} from 'react';

export interface FeedbackPrefs {
  soundEnabled: boolean;
  hapticsEnabled: boolean;
}

export type FeedbackKind =
  | 'tap'
  | 'nav'
  | 'toggleOn'
  | 'toggleOff'
  | 'success'
  | 'scrub'
  | 'suckOpen'
  | 'suckClose'
  | 'pop'
  | 'hover';

const STORAGE_KEY = 'mudai_feedback_prefs_v1';

const DEFAULT_PREFS: FeedbackPrefs = {
  soundEnabled: true,
  hapticsEnabled: true,
};

let cachedPrefs: FeedbackPrefs = loadPrefs();
const listeners = new Set<() => void>();
let audioCtx: AudioContext | null = null;
let cachedNoiseBuffer: AudioBuffer | null = null;
let lastFeedbackTs = 0;
let lastScrubTs = 0;
let lastHoverTs = 0;
let lastSuckTs = 0;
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

function getAudioContext(requireRunning = false): AudioContext | null {
  if (typeof window === 'undefined') return null;
  try {
    const Ctor =
      window.AudioContext ||
      (window as unknown as {webkitAudioContext?: typeof AudioContext}).webkitAudioContext;
    if (!Ctor) return null;
    if (!audioCtx) {
      if (requireRunning) return null;
      audioCtx = new Ctor();
    }
    if (requireRunning && audioCtx.state !== 'running') {
      return null;
    }
    if (audioCtx.state === 'suspended') {
      void audioCtx.resume().catch(() => {});
    }
    return audioCtx;
  } catch {
    return null;
  }
}

function getNoiseBuffer(ctx: AudioContext): AudioBuffer {
  if (cachedNoiseBuffer && cachedNoiseBuffer.sampleRate === ctx.sampleRate) {
    return cachedNoiseBuffer;
  }
  const length = Math.floor(ctx.sampleRate * 0.4);
  const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  // Smooth pink-ish noise for airy macOS glass whoosh
  let b0 = 0;
  let b1 = 0;
  let b2 = 0;
  for (let i = 0; i < length; i++) {
    const white = Math.random() * 2 - 1;
    b0 = 0.997 * b0 + white * 0.029;
    b1 = 0.985 * b1 + white * 0.032;
    b2 = 0.950 * b2 + white * 0.048;
    data[i] = Math.max(-1, Math.min(1, (b0 + b1 + b2 + white * 0.14) * 0.9));
  }
  cachedNoiseBuffer = buffer;
  return buffer;
}

// Synthesized crystalline Apple Liquid Glass & macOS Suck sound effects (zero external audio deps)
export function playGlassSound(kind: FeedbackKind = 'tap'): void {
  if (!cachedPrefs.soundEnabled) return;
  // Never wake AudioContext on passive hover before first user interaction
  const ctx = getAudioContext(kind === 'hover');
  if (!ctx) return;

  try {
    const now = ctx.currentTime;
    const master = ctx.createGain();
    master.connect(ctx.destination);

    if (kind === 'suckOpen') {
      // Silky fluid glass bloom: whisper-soft air breath + warm rising harmonic interval
      const air = ctx.createBufferSource();
      air.buffer = getNoiseBuffer(ctx);
      const filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.Q.setValueAtTime(1.9, now);
      filter.frequency.setValueAtTime(380, now);
      filter.frequency.exponentialRampToValueAtTime(1020, now + 0.18);

      const airGain = ctx.createGain();
      airGain.gain.setValueAtTime(0.0001, now);
      airGain.gain.exponentialRampToValueAtTime(0.028, now + 0.05);
      airGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.21);

      air.connect(filter);
      filter.connect(airGain);
      airGain.connect(master);
      air.start(now);
      air.stop(now + 0.23);

      const osc1 = ctx.createOscillator();
      osc1.type = 'sine';
      osc1.frequency.setValueAtTime(310, now);
      osc1.frequency.exponentialRampToValueAtTime(580, now + 0.16);

      const osc2 = ctx.createOscillator();
      osc2.type = 'sine';
      osc2.frequency.setValueAtTime(465, now + 0.018);
      osc2.frequency.exponentialRampToValueAtTime(870, now + 0.19);

      const toneGain = ctx.createGain();
      toneGain.gain.setValueAtTime(0.0001, now);
      toneGain.gain.exponentialRampToValueAtTime(0.04, now + 0.035);
      toneGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.22);

      const overtoneGain = ctx.createGain();
      overtoneGain.gain.setValueAtTime(0.24, now);

      osc1.connect(toneGain);
      osc2.connect(overtoneGain);
      overtoneGain.connect(toneGain);
      toneGain.connect(master);

      osc1.start(now);
      osc2.start(now + 0.018);
      osc1.stop(now + 0.24);
      osc2.stop(now + 0.24);
      return;
    }

    if (kind === 'suckClose') {
      // Gentle velvety glass exhale on close
      const air = ctx.createBufferSource();
      air.buffer = getNoiseBuffer(ctx);
      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(920, now);
      filter.frequency.exponentialRampToValueAtTime(240, now + 0.2);

      const airGain = ctx.createGain();
      airGain.gain.setValueAtTime(0.0001, now);
      airGain.gain.exponentialRampToValueAtTime(0.026, now + 0.035);
      airGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.22);

      air.connect(filter);
      filter.connect(airGain);
      airGain.connect(master);
      air.start(now);
      air.stop(now + 0.24);

      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(540, now);
      osc.frequency.exponentialRampToValueAtTime(255, now + 0.18);

      const oscGain = ctx.createGain();
      oscGain.gain.setValueAtTime(0.0001, now);
      oscGain.gain.exponentialRampToValueAtTime(0.036, now + 0.025);
      oscGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.21);

      osc.connect(oscGain);
      oscGain.connect(master);
      osc.start(now);
      osc.stop(now + 0.23);
      return;
    }

    if (kind === 'pop') {
      // Soft liquid bubble pop for search tray & drawer transitions
      master.gain.setValueAtTime(0.0001, now);
      master.gain.exponentialRampToValueAtTime(0.044, now + 0.008);
      master.gain.exponentialRampToValueAtTime(0.0001, now + 0.095);

      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(420, now);
      osc.frequency.exponentialRampToValueAtTime(790, now + 0.068);
      osc.connect(master);
      osc.start(now);
      osc.stop(now + 0.1);
      return;
    }

    if (kind === 'hover') {
      // Whisper-soft crystalline shimmer note on card/stat hover
      master.gain.setValueAtTime(0.0001, now);
      master.gain.exponentialRampToValueAtTime(0.013, now + 0.006);
      master.gain.exponentialRampToValueAtTime(0.0001, now + 0.052);

      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(1360, now);
      osc.frequency.exponentialRampToValueAtTime(1740, now + 0.045);
      osc.connect(master);
      osc.start(now);
      osc.stop(now + 0.056);
      return;
    }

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
  if (kind === 'hover') return;
  try {
    // 1. Android & standard Vibration API
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      const pattern =
        kind === 'nav'
          ? 14
          : kind === 'success'
            ? [10, 26, 14]
            : kind === 'suckOpen'
              ? [7, 16, 11]
              : kind === 'suckClose'
                ? [11, 14, 6]
                : kind === 'pop'
                  ? 7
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

  if (kind === 'hover') {
    if (now - lastHoverTs < 240) return;
    lastHoverTs = now;
    playGlassSound('hover');
    return;
  }

  if (kind === 'scrub') {
    if (now - lastScrubTs < 65) return;
    lastScrubTs = now;
    playGlassSound('scrub');
    triggerHaptic('scrub');
    return;
  }

  if (kind === 'suckOpen' || kind === 'suckClose' || kind === 'pop') {
    if (now - lastSuckTs < 90) return;
    lastSuckTs = now;
    playGlassSound(kind);
    triggerHaptic(kind);
    return;
  }

  // Deduplicate rapid double-triggers on the same tap (e.g. explicit nav handler + global listener)
  if (now - lastFeedbackTs < 45) return;
  lastFeedbackTs = now;
  playGlassSound(kind);
  triggerHaptic(kind);
}
