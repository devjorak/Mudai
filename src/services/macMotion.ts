/**
 * Apple Fluid Spatial Morph (macOS / iOS 26 Liquid Glass Emergence).
 * Anchors seamlessly to the clicked card/icon coordinate so sheets, modals, and the reader
 * unfurl smoothly from the user's touch point with true spring physics and optical focus—
 * zero text distortion, natural momentum, and effortless exit continuity.
 */

export interface MacLaunchOrigin {
  x: number;
  y: number;
  timestamp: number;
}

interface FluidOriginGeometry {
  dx: number;
  dy: number;
  oxPct: number;
  oyPct: number;
}

let lastLaunchOrigin: MacLaunchOrigin | null = null;

export function recordMacLaunchOrigin(x: number, y: number, target?: HTMLElement | null): void {
  if (typeof window === 'undefined') return;
  let ox = x;
  let oy = y;

  if (target) {
    const clickable = target.closest(
      'button, a, article, [role="button"], .liquid-hover-group',
    ) as HTMLElement | null;
    if (clickable) {
      const rect = clickable.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0 && rect.width < window.innerWidth * 0.85) {
        ox = rect.left + rect.width / 2;
        oy = rect.top + rect.height / 2;
      }
    }
  }

  if (ox === 0 && oy === 0) return;
  lastLaunchOrigin = {x: ox, y: oy, timestamp: Date.now()};
}

function getFluidOriginGeometry(): FluidOriginGeometry {
  if (typeof window === 'undefined' || !lastLaunchOrigin) {
    return {dx: 0, dy: 24, oxPct: 50, oyPct: 56};
  }
  if (Date.now() - lastLaunchOrigin.timestamp > 2600) {
    return {dx: 0, dy: 24, oxPct: 50, oyPct: 56};
  }

  const vw = Math.max(1, window.innerWidth);
  const vh = Math.max(1, window.innerHeight);
  const cx = vw / 2;
  const cy = vh / 2;
  const rawDx = lastLaunchOrigin.x - cx;
  const rawDy = lastLaunchOrigin.y - cy;

  // Keep travel distance gentle and grounded so emergence always feels silky & natural
  const maxDx = Math.min(120, vw * 0.16);
  const maxDy = Math.min(110, vh * 0.16);

  const dx = Math.max(-maxDx, Math.min(maxDx, rawDx * 0.28));
  const dy = Math.max(-maxDy, Math.min(maxDy, rawDy * 0.28));

  // Softly bias transform-origin toward the clicked quadrant (clamped 22%–78% to avoid harsh warping)
  const oxPct = Math.max(22, Math.min(78, Math.round(50 + (rawDx / vw) * 56)));
  const oyPct = Math.max(22, Math.min(78, Math.round(50 + (rawDy / vh) * 56)));

  return {dx: Math.round(dx), dy: Math.round(dy), oxPct, oyPct};
}

export const MAC_BACKDROP_TRANSITION = {
  duration: 0.26,
  ease: [0.22, 1, 0.36, 1] as const,
};

export function createMacAppMotion(_originScale = 0.88) {
  const {dx, dy, oxPct, oyPct} = getFluidOriginGeometry();

  return {
    style: {
      transformOrigin: `${oxPct}% ${oyPct}%`,
    },
    initial: {
      opacity: 0,
      scale: 0.88,
      x: dx,
      y: dy + 10,
      filter: 'blur(10px)',
    },
    animate: {
      opacity: 1,
      scale: 1,
      x: 0,
      y: 0,
      filter: 'blur(0px)',
      transition: {
        type: 'spring' as const,
        stiffness: 330,
        damping: 30,
        mass: 0.82,
        opacity: {duration: 0.2, ease: [0.22, 1, 0.36, 1] as const},
        filter: {duration: 0.28, ease: [0.22, 1, 0.36, 1] as const},
      },
    },
    exit: {
      opacity: 0,
      scale: 0.91,
      x: Math.round(dx * 0.72),
      y: Math.round(dy * 0.72) + 8,
      filter: 'blur(8px)',
      transition: {
        duration: 0.24,
        ease: [0.32, 0.72, 0, 1] as const,
      },
    },
  };
}

export function createMacReaderMotion() {
  const {dx, dy, oxPct, oyPct} = getFluidOriginGeometry();

  return {
    style: {
      transformOrigin: `${oxPct}% ${oyPct}%`,
    },
    initial: {
      opacity: 0,
      scale: 0.92,
      x: Math.round(dx * 0.65),
      y: Math.round(dy * 0.65),
      borderRadius: 30,
      filter: 'blur(10px)',
    },
    animate: {
      opacity: 1,
      scale: 1,
      x: 0,
      y: 0,
      borderRadius: 0,
      filter: 'blur(0px)',
      transition: {
        type: 'spring' as const,
        stiffness: 310,
        damping: 31,
        mass: 0.86,
        opacity: {duration: 0.22, ease: [0.22, 1, 0.36, 1] as const},
        borderRadius: {duration: 0.32, ease: [0.22, 1, 0.36, 1] as const},
        filter: {duration: 0.28, ease: [0.22, 1, 0.36, 1] as const},
      },
    },
    exit: {
      opacity: 0,
      scale: 0.93,
      x: Math.round(dx * 0.55),
      y: Math.round(dy * 0.55),
      borderRadius: 28,
      filter: 'blur(8px)',
      transition: {
        duration: 0.25,
        ease: [0.32, 0.72, 0, 1] as const,
      },
    },
  };
}
