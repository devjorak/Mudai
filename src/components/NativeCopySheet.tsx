import React, {useCallback, useEffect, useRef} from 'react';
import {createPortal} from 'react-dom';
import {AnimatePresence, motion} from 'motion/react';
import {X} from 'lucide-react';
import {triggerFeedback} from '../services/feedbackService';

export async function copyTextToClipboard(text: string): Promise<boolean> {
  const value = text.trim();
  if (!value) return false;

  try {
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(value);
      return true;
    }
  } catch {
    // Fall through to legacy textarea fallback for restricted WebViews
  }

  try {
    if (typeof document === 'undefined') return false;
    const textarea = document.createElement('textarea');
    textarea.value = value;
    textarea.setAttribute('readonly', '');
    textarea.style.position = 'fixed';
    textarea.style.opacity = '0';
    textarea.style.pointerEvents = 'none';
    document.body.appendChild(textarea);
    textarea.focus();
    textarea.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(textarea);
    return ok;
  } catch {
    return false;
  }
}

export async function shareSeriesText(
  title: string,
  text: string,
): Promise<'shared' | 'copied' | 'failed'> {
  try {
    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      await navigator.share({title, text});
      return 'shared';
    }
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      return 'shared';
    }
  }
  const copied = await copyTextToClipboard(text);
  return copied ? 'copied' : 'failed';
}

export function useLongPress(onLongPress: () => void, delayMs = 420) {
  const timerRef = useRef<number | null>(null);
  const startPosRef = useRef<{x: number; y: number} | null>(null);
  const firedRef = useRef(false);
  const firedAtRef = useRef(0);
  const suppressCleanupRef = useRef<(() => void) | null>(null);
  const callbackRef = useRef(onLongPress);
  callbackRef.current = onLongPress;

  const clearTimer = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    startPosRef.current = null;
  }, []);

  const installTrailingClickSuppressor = useCallback(() => {
    suppressCleanupRef.current?.();
    let releaseTimer: number | null = null;
    const swallowClick = (ev: MouseEvent) => {
      ev.preventDefault();
      ev.stopPropagation();
      ev.stopImmediatePropagation();
      cleanup();
    };
    const handlePointerUp = () => {
      if (releaseTimer !== null) window.clearTimeout(releaseTimer);
      releaseTimer = window.setTimeout(cleanup, 120);
    };
    const handleFreshPointerDown = () => {
      cleanup();
    };
    const safetyTimer = window.setTimeout(cleanup, 4000);
    function cleanup() {
      window.clearTimeout(safetyTimer);
      if (releaseTimer !== null) {
        window.clearTimeout(releaseTimer);
        releaseTimer = null;
      }
      window.removeEventListener('click', swallowClick, true);
      window.removeEventListener('pointerup', handlePointerUp, true);
      window.removeEventListener('pointerdown', handleFreshPointerDown, true);
      if (suppressCleanupRef.current === cleanup) {
        suppressCleanupRef.current = null;
      }
    }
    suppressCleanupRef.current = cleanup;
    window.addEventListener('click', swallowClick, true);
    window.addEventListener('pointerup', handlePointerUp, true);
    window.addEventListener('pointerdown', handleFreshPointerDown, true);
  }, []);

  useEffect(
    () => () => {
      clearTimer();
      suppressCleanupRef.current?.();
    },
    [clearTimer],
  );

  const onPointerDown = useCallback(
    (e: React.PointerEvent) => {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      firedRef.current = false;
      startPosRef.current = {x: e.clientX, y: e.clientY};
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
      timerRef.current = window.setTimeout(() => {
        timerRef.current = null;
        firedRef.current = true;
        firedAtRef.current = performance.now();
        installTrailingClickSuppressor();
        triggerFeedback('tap');
        callbackRef.current();
      }, delayMs);
    },
    [delayMs, installTrailingClickSuppressor],
  );

  const onPointerMove = useCallback(
    (e: React.PointerEvent) => {
      const start = startPosRef.current;
      if (!start || timerRef.current === null) return;
      if (Math.hypot(e.clientX - start.x, e.clientY - start.y) > 10) {
        clearTimer();
      }
    },
    [clearTimer],
  );

  const onContextMenu = useCallback(
    (e: React.MouseEvent) => {
      e.preventDefault();
      e.stopPropagation();
      clearTimer();
      // Mobile browsers also fire contextmenu during a long hold — avoid re-triggering
      if (firedRef.current && performance.now() - firedAtRef.current < 900) {
        return;
      }
      firedRef.current = true;
      firedAtRef.current = performance.now();
      triggerFeedback('tap');
      callbackRef.current();
    },
    [clearTimer],
  );

  const consumeLongPress = useCallback(() => {
    if (firedRef.current) {
      firedRef.current = false;
      return true;
    }
    return false;
  }, []);

  return {
    bind: {
      onPointerDown,
      onPointerMove,
      onPointerUp: clearTimer,
      onPointerLeave: clearTimer,
      onPointerCancel: clearTimer,
      onContextMenu,
    },
    consumeLongPress,
  };
}

export interface NativeSheetAction {
  id: string;
  label: string;
  sublabel?: string;
  icon: React.ReactNode;
  onSelect: () => void;
}

interface NativeActionSheetProps {
  open: boolean;
  title: string;
  subtitle?: string;
  actions: NativeSheetAction[];
  onClose: () => void;
}

export const NativeActionSheet: React.FC<NativeActionSheetProps> = ({
  open,
  title,
  subtitle,
  actions,
  onClose,
}) => {
  const backdropPointerDownRef = useRef(false);
  const openedAtRef = useRef(0);

  useEffect(() => {
    if (!open) {
      backdropPointerDownRef.current = false;
      return;
    }
    openedAtRef.current = performance.now();
    backdropPointerDownRef.current = false;

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  const sheetContent = (
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{opacity: 0}}
          animate={{opacity: 1}}
          exit={{opacity: 0}}
          transition={{duration: 0.16}}
          onPointerDown={(e) => {
            if (e.target !== e.currentTarget) {
              backdropPointerDownRef.current = false;
              return;
            }
            if (performance.now() - openedAtRef.current < 180) {
              backdropPointerDownRef.current = false;
              return;
            }
            backdropPointerDownRef.current = true;
          }}
          onClick={(e) => {
            e.stopPropagation();
            if (e.target === e.currentTarget && backdropPointerDownRef.current) {
              backdropPointerDownRef.current = false;
              onClose();
            }
          }}
          role="dialog"
          aria-modal="true"
          aria-label={title}
          className="fixed inset-0 z-[95] flex items-end sm:items-center justify-center bg-black/75 p-3 sm:p-4 pb-safe"
        >
          <motion.div
            initial={{opacity: 0, y: 24, scale: 0.97}}
            animate={{opacity: 1, y: 0, scale: 1}}
            exit={{opacity: 0, y: 18, scale: 0.97}}
            transition={{duration: 0.18, ease: [0.16, 1, 0.3, 1]}}
            onPointerDown={(e) => {
              e.stopPropagation();
              backdropPointerDownRef.current = false;
            }}
            onClick={(e) => e.stopPropagation()}
            className="liquid-glass-modal w-full max-w-sm rounded-[26px] p-4 space-y-3"
          >
            <div className="flex items-start justify-between gap-3 px-1">
              <div className="min-w-0">
                <p className="truncate text-sm font-semibold text-[#F4F4F5]">{title}</p>
                {subtitle && (
                  <p className="mt-0.5 truncate text-[11px] text-[#A1A1AA]">{subtitle}</p>
                )}
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close options"
                className="liquid-hud-btn flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-[#A1A1AA] hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="space-y-1.5">
              {actions.map((action) => (
                <button
                  key={action.id}
                  type="button"
                  onClick={() => {
                    triggerFeedback('tap');
                    onClose();
                    action.onSelect();
                  }}
                  className="liquid-glass-subtle flex min-h-[46px] w-full items-center gap-3 rounded-2xl px-3.5 py-2.5 text-left text-sm font-medium text-[#F4F4F5]"
                >
                  <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-white/[0.06] text-[#E4E4E7]">
                    {action.icon}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[13px] font-semibold text-[#F4F4F5]">
                      {action.label}
                    </span>
                    {action.sublabel && (
                      <span className="block truncate text-[11px] text-[#A1A1AA]">
                        {action.sublabel}
                      </span>
                    )}
                  </span>
                </button>
              ))}
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );

  if (typeof document === 'undefined') return null;
  return createPortal(sheetContent, document.body);
};
