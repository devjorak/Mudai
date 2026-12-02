import React, {useMemo} from 'react';
import {motion} from 'motion/react';
import {isAndroidStandaloneWebView, useSimpleMode} from '../services/appearancePrefs';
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
  const isNativeFast = useMemo(() => isAndroidStandaloneWebView(), []) || simpleMode;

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
              (isNativeFast ? (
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

        if (isNativeFast) {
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
  const isNativeFast = useMemo(() => isAndroidStandaloneWebView(), []) || simpleMode;

  if (isNativeFast) {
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
