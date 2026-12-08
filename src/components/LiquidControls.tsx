import React, {useCallback, useRef, useState} from 'react';
import {AnimatePresence, motion} from 'motion/react';
import {useSimpleMode} from '../services/appearancePrefs';
import {triggerFeedback} from '../services/feedbackService';

export const LIQUID_SEGMENT_SPRING = {
  type: 'spring' as const,
  stiffness: 460,
  damping: 34,
  mass: 0.72,
};

export const LIQUID_SWITCH_SPRING = {
  type: 'spring' as const,
  stiffness: 520,
  damping: 32,
  mass: 0.65,
};

export interface LiquidSegmentOption<T extends string> {
  value: T;
  label: string;
  count?: number;
  icon?: React.ReactNode;
}

interface LiquidSegmentedControlProps<T extends string> {
  options: ReadonlyArray<LiquidSegmentOption<T>>;
  value: T;
  onChange: (value: T) => void;
  layoutId: string;
  ariaLabel: string;
  /** 'pill' for sleek single-row capsule controls, 'grid' for responsive multi-column selectors */
  variant?: 'pill' | 'grid';
  /** Compact height for dense HUD bars vs comfortable touch height for sheets/settings */
  size?: 'sm' | 'md';
  className?: string;
  gridClassName?: string;
}

export function LiquidSegmentedControl<T extends string>({
  options,
  value,
  onChange,
  layoutId,
  ariaLabel,
  variant = 'pill',
  size = 'md',
  className = '',
  gridClassName = 'grid-cols-2',
}: LiquidSegmentedControlProps<T>) {
  const [simpleMode] = useSimpleMode();

  const isPill = variant === 'pill';
  const trackRadius = isPill ? 'rounded-full' : 'rounded-2xl';
  const thumbRadius = isPill ? 'rounded-full' : 'rounded-[13px]';
  const itemHeight = size === 'sm' ? 'min-h-[32px] px-3' : 'min-h-[42px] px-3.5';

  const hasHiddenClass = /\bhidden\b/.test(className);
  const layoutClass = isPill
    ? hasHiddenClass
      ? 'items-center gap-0.5'
      : 'inline-flex items-center gap-0.5'
    : hasHiddenClass
      ? `${gridClassName} gap-1`
      : `grid ${gridClassName} gap-1`;

  return (
    <div
      role="radiogroup"
      aria-label={ariaLabel}
      className={`liquid-segment-track ${trackRadius} p-[3px] ${layoutClass} ${className}`}
    >
      {options.map((opt) => {
        const active = opt.value === value;
        const inner = (
          <>
            {active &&
              (simpleMode ? (
                <span
                  aria-hidden="true"
                  className={`liquid-segment-thumb inset-0 ${thumbRadius}`}
                />
              ) : (
                <motion.span
                  layoutId={layoutId}
                  transition={LIQUID_SEGMENT_SPRING}
                  aria-hidden="true"
                  className={`liquid-segment-thumb inset-0 ${thumbRadius}`}
                />
              ))}
            <span
              className={`relative z-10 inline-flex items-center gap-1.5 ${
                active ? 'liquid-segment-label-active' : ''
              }`}
            >
              {opt.icon}
              <span className="liquid-btn-glow">{opt.label}</span>
              {typeof opt.count === 'number' && opt.count > 0 && (
                <span
                  className={`font-mono text-[11px] tabular-nums transition-colors ${
                    active ? 'text-white/85' : 'text-[#71717A]'
                  }`}
                >
                  {opt.count}
                </span>
              )}
            </span>
          </>
        );

        const sharedClass = `relative inline-flex ${itemHeight} ${thumbRadius} items-center justify-center gap-1.5 text-xs font-medium tracking-[-0.01em] whitespace-nowrap select-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/45 ${
          active ? 'font-semibold text-white' : 'text-[#A1A1AA] hover:text-[#F4F4F5]'
        }`;

        if (simpleMode) {
          return (
            <button
              key={opt.value}
              type="button"
              role="radio"
              aria-checked={active}
              onClick={() => {
                if (opt.value !== value) {
                  triggerFeedback('tap');
                  onChange(opt.value);
                }
              }}
              className={sharedClass}
            >
              {inner}
            </button>
          );
        }

        return (
          <motion.button
            key={opt.value}
            type="button"
            role="radio"
            aria-checked={active}
            whileTap={{scale: 0.96}}
            onClick={() => {
              if (opt.value !== value) {
                triggerFeedback('tap');
                onChange(opt.value);
              }
            }}
            className={`${sharedClass} transition-colors duration-150`}
          >
            {inner}
          </motion.button>
        );
      })}
    </div>
  );
}

interface LiquidSwitchProps {
  checked: boolean;
  onChange: (next: boolean) => void;
  ariaLabel?: string;
}

export const LiquidSwitch: React.FC<LiquidSwitchProps> = ({checked, onChange, ariaLabel}) => {
  const [simpleMode] = useSimpleMode();

  if (simpleMode) {
    return (
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-label={ariaLabel}
        data-checked={checked ? 'true' : 'false'}
        onClick={() => {
          triggerFeedback('tap');
          onChange(!checked);
        }}
        className="liquid-switch-track relative inline-flex h-[30px] w-[52px] shrink-0 items-center rounded-full p-[3px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/45 cursor-pointer"
      >
        <span
          className={`liquid-switch-thumb block h-[22px] w-[22px] rounded-full ${
            checked ? 'ml-auto' : 'mr-auto'
          }`}
        />
      </button>
    );
  }

  return (
    <motion.button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={ariaLabel}
      data-checked={checked ? 'true' : 'false'}
      whileTap={{scale: 0.94}}
      onClick={() => {
        triggerFeedback('tap');
        onChange(!checked);
      }}
      className="liquid-switch-track relative inline-flex h-[30px] w-[52px] shrink-0 items-center rounded-full p-[3px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/45 cursor-pointer"
    >
      <motion.span
        layout
        transition={LIQUID_SWITCH_SPRING}
        className={`liquid-switch-thumb block h-[22px] w-[22px] rounded-full ${
          checked ? 'ml-auto' : 'mr-auto'
        }`}
      />
    </motion.button>
  );
};

const SLIDER_THUMB_SIZE = 20;
const SLIDER_THUMB_HALF = SLIDER_THUMB_SIZE / 2;

export interface LiquidSliderProps {
  min: number;
  max: number;
  step?: number;
  value: number;
  onChange: (value: number) => void;
  ariaLabel: string;
  formatValueText?: (value: number) => string;
  renderTooltip?: (value: number, pct: number) => React.ReactNode;
  variant?: 'prism' | 'scrubber';
  haptic?: boolean;
  className?: string;
}

/**
 * Precision pointer-captured horizontal slider with exact 1:1 finger-to-thumb centering.
 * Eliminates browser native `<input type="range">` vertical/horizontal drift across WebView & Safari.
 */
export const LiquidSlider: React.FC<LiquidSliderProps> = ({
  min,
  max,
  step = 1,
  value,
  onChange,
  ariaLabel,
  formatValueText,
  renderTooltip,
  variant = 'prism',
  haptic = true,
  className = '',
}) => {
  const [simpleMode] = useSimpleMode();
  const [dragging, setDragging] = useState(false);
  const trackRef = useRef<HTMLDivElement | null>(null);
  const rectRef = useRef<DOMRect | null>(null);
  const draggingRef = useRef(false);
  const lastValueRef = useRef(value);
  lastValueRef.current = value;

  const span = Math.max(0, max - min);
  const clampedValue = Math.min(max, Math.max(min, value));
  const ratio = span > 0 ? (clampedValue - min) / span : 0;
  const pct = Math.round(ratio * 100);
  const disabled = span <= 0;

  const commitValue = useCallback(
    (next: number) => {
      const clamped = Math.min(max, Math.max(min, next));
      if (clamped === lastValueRef.current) return;
      lastValueRef.current = clamped;
      if (haptic) triggerFeedback('scrub');
      onChange(clamped);
    },
    [haptic, max, min, onChange],
  );

  const updateFromClientX = useCallback(
    (clientX: number) => {
      if (disabled) return;
      const rect = rectRef.current ?? trackRef.current?.getBoundingClientRect();
      if (!rect) return;
      const usableLeft = rect.left + SLIDER_THUMB_HALF;
      const usableWidth = Math.max(1, rect.width - SLIDER_THUMB_SIZE);
      const rawRatio = Math.min(1, Math.max(0, (clientX - usableLeft) / usableWidth));
      const stepped = step > 0 ? Math.round((rawRatio * span) / step) * step : rawRatio * span;
      commitValue(min + stepped);
    },
    [commitValue, disabled, min, span, step],
  );

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (disabled) return;
    e.preventDefault();
    e.stopPropagation();
    rectRef.current = trackRef.current?.getBoundingClientRect() ?? null;
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Ignore synthetic events without pointer capture
    }
    draggingRef.current = true;
    setDragging(true);
    updateFromClientX(e.clientX);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!draggingRef.current) return;
    e.preventDefault();
    e.stopPropagation();
    updateFromClientX(e.clientX);
  };

  const handlePointerEnd = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!draggingRef.current) return;
    e.preventDefault();
    e.stopPropagation();
    try {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    } catch {
      // Ignore release errors
    }
    draggingRef.current = false;
    rectRef.current = null;
    setDragging(false);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (disabled) return;
    const delta = step > 0 ? step : 1;
    if (e.key === 'ArrowRight' || e.key === 'ArrowUp') {
      e.preventDefault();
      commitValue(clampedValue + delta);
    } else if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') {
      e.preventDefault();
      commitValue(clampedValue - delta);
    } else if (e.key === 'Home') {
      e.preventDefault();
      commitValue(min);
    } else if (e.key === 'End') {
      e.preventDefault();
      commitValue(max);
    }
  };

  const thumbCenterCss = `calc(${SLIDER_THUMB_HALF}px + (100% - ${SLIDER_THUMB_SIZE}px) * ${ratio.toFixed(5)})`;
  const fillWidthCss = ratio <= 0 ? '0px' : ratio >= 1 ? '100%' : thumbCenterCss;

  return (
    <div
      ref={trackRef}
      role="slider"
      tabIndex={disabled ? -1 : 0}
      aria-label={ariaLabel}
      aria-valuemin={min}
      aria-valuemax={max}
      aria-valuenow={clampedValue}
      aria-valuetext={formatValueText ? formatValueText(clampedValue) : undefined}
      aria-disabled={disabled || undefined}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerEnd}
      onPointerCancel={handlePointerEnd}
      onKeyDown={handleKeyDown}
      className={`relative flex h-8 w-full touch-none select-none items-center rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/45 ${
        disabled ? 'opacity-45 cursor-default' : 'cursor-pointer'
      } ${className}`}
    >
      {/* Floating Callout centered directly above the thumb while dragging */}
      {renderTooltip && (
        <AnimatePresence>
          {dragging && !disabled && (
            <motion.div
              initial={simpleMode ? {opacity: 1} : {opacity: 0, y: 6, scale: 0.94}}
              animate={{opacity: 1, y: 0, scale: 1}}
              exit={simpleMode ? {opacity: 0} : {opacity: 0, y: 4, scale: 0.95}}
              transition={{duration: 0.12}}
              style={{
                left: `clamp(48px, ${thumbCenterCss}, calc(100% - 48px))`,
              }}
              className="liquid-scrub-callout pointer-events-none absolute -top-9 z-20 -translate-x-1/2 rounded-full px-3 py-1 font-mono text-xs font-semibold text-white whitespace-nowrap tabular-nums"
            >
              {renderTooltip(clampedValue, pct)}
            </motion.div>
          )}
        </AnimatePresence>
      )}

      {/* Recessed Glass Track centered vertically */}
      <div
        className={`liquid-slider-track pointer-events-none relative w-full overflow-hidden rounded-full ${
          variant === 'scrubber' ? 'h-[6px]' : 'h-[7px]'
        }`}
      >
        <div
          className={`h-full rounded-full ${
            variant === 'scrubber' ? 'bg-white/45' : 'liquid-prism-fill'
          }`}
          style={{width: fillWidthCss}}
        />
      </div>

      {/* Exact-Center Thumb Anchor (decoupled from active scale so thumb NEVER shifts off-center) */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute top-1/2 flex h-[20px] w-[20px] -translate-x-1/2 -translate-y-1/2 items-center justify-center"
        style={{left: thumbCenterCss}}
      >
        <span
          className={`liquid-slider-thumb block h-[20px] w-[20px] rounded-full origin-center transition-transform duration-140 ease-out ${
            dragging ? 'liquid-slider-thumb-active scale-[1.18]' : 'scale-100'
          }`}
        />
      </div>
    </div>
  );
};

