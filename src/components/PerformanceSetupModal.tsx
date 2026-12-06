import React, {useState} from 'react';
import {Check, Sparkles, Zap} from 'lucide-react';
import {
  isMobileOrTouchDevice,
  markVisualModePromptDone,
  setSimpleMode,
} from '../services/appearancePrefs';

interface PerformanceSetupModalProps {
  open: boolean;
  onComplete: (chosenSimpleMode: boolean) => void;
}

export const PerformanceSetupModal: React.FC<PerformanceSetupModalProps> = ({
  open,
  onComplete,
}) => {
  const isMobile = isMobileOrTouchDevice();
  // Default highlight: Smooth Mode on phones, Liquid Glass on PC
  const [selectedMode, setSelectedMode] = useState<'smooth' | 'glass'>(
    isMobile ? 'smooth' : 'glass',
  );

  if (!open) return null;

  const handleConfirm = () => {
    const useSmooth = selectedMode === 'smooth';
    setSimpleMode(useSmooth);
    markVisualModePromptDone();
    onComplete(useSmooth);
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="visual-mode-setup-title"
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/85 p-3 sm:p-4"
    >
      <div className="w-full max-w-md rounded-[26px] border border-white/14 bg-[#0D0E12] p-5 sm:p-6 shadow-[0_24px_64px_rgba(0,0,0,0.92)] space-y-5">
        <div className="space-y-1.5">
          <p className="font-mono text-[10px] uppercase tracking-[0.18em] text-[#A1A1AA]">
            First-Time Setup
          </p>
          <h2
            id="visual-mode-setup-title"
            className="text-xl font-bold tracking-tight text-[#F4F4F5]"
          >
            Choose your look &amp; speed
          </h2>
          <p className="text-xs leading-relaxed text-[#A1A1AA]">
            Want ultra-smooth, zero-lag scrolling without heavy visual effects, or full Liquid Glass
            visuals? You can switch anytime in Settings.
          </p>
        </div>

        <div className="space-y-3">
          {/* Option 1: Smooth Native Mode (Clean Zero-Effects OLED) */}
          <button
            type="button"
            onClick={() => setSelectedMode('smooth')}
            className={`w-full rounded-2xl border p-4 text-left transition-colors ${
              selectedMode === 'smooth'
                ? 'border-white/55 bg-[#171921]'
                : 'border-white/10 bg-[#111319] hover:border-white/20'
            }`}
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-start gap-3 min-w-0">
                <div
                  className={`mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border ${
                    selectedMode === 'smooth'
                      ? 'border-white/30 bg-white text-black'
                      : 'border-white/12 bg-[#1B1E28] text-[#E4E4E7]'
                  }`}
                >
                  <Zap className="h-4 w-4" />
                </div>
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-semibold text-[#F4F4F5]">
                      Smooth Mode (Zero Lag)
                    </span>
                    {isMobile && (
                      <span className="rounded-md border border-emerald-400/35 bg-emerald-500/15 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-emerald-300">
                        Recommended for Phone
                      </span>
                    )}
                  </div>
                  <p className="text-xs leading-relaxed text-[#A1A1AA]">
                    Clean, crisp flat OLED dark interface with all blur, glows, and heavy animations
                    turned off for instant zero-lag scrolling and better battery life.
                  </p>
                </div>
              </div>
              <span
                className={`mt-1 flex h-5 w-5 shrink-0 items-center justify-center rounded-full border ${
                  selectedMode === 'smooth'
                    ? 'border-white bg-white text-black'
                    : 'border-white/25 bg-transparent text-transparent'
                }`}
              >
                <Check className="h-3 w-3" strokeWidth={3} />
              </span>
            </div>
          </button>

          {/* Option 2: Liquid Glass Mode (Full Visual Effects) */}
          <button
            type="button"
            onClick={() => setSelectedMode('glass')}
            className={`w-full rounded-2xl border p-4 text-left transition-colors ${
              selectedMode === 'glass'
                ? 'border-white/55 bg-[#171921]'
                : 'border-white/10 bg-[#111319] hover:border-white/20'
            }`}
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-start gap-3 min-w-0">
                <div
                  className={`mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border ${
                    selectedMode === 'glass'
                      ? 'border-white/30 bg-white text-black'
                      : 'border-white/12 bg-[#1B1E28] text-[#E4E4E7]'
                  }`}
                >
                  <Sparkles className="h-4 w-4" />
                </div>
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-semibold text-[#F4F4F5]">
                      Liquid Glass Mode
                    </span>
                    {!isMobile && (
                      <span className="rounded-md border border-white/20 bg-white/10 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-[#E4E4E7]">
                        Recommended for PC
                      </span>
                    )}
                  </div>
                  <p className="text-xs leading-relaxed text-[#A1A1AA]">
                    Full frosted glass top bar, floating bottom capsule dock, metallic highlights,
                    and smooth animations.
                  </p>
                </div>
              </div>
              <span
                className={`mt-1 flex h-5 w-5 shrink-0 items-center justify-center rounded-full border ${
                  selectedMode === 'glass'
                    ? 'border-white bg-white text-black'
                    : 'border-white/25 bg-transparent text-transparent'
                }`}
              >
                <Check className="h-3 w-3" strokeWidth={3} />
              </span>
            </div>
          </button>
        </div>

        <button
          type="button"
          onClick={handleConfirm}
          className="flex min-h-[46px] w-full items-center justify-center gap-2 rounded-2xl bg-[#F4F4F5] px-4 text-sm font-semibold text-[#09090B] active:scale-[0.98] transition-transform"
        >
          {selectedMode === 'smooth' ? (
            <>
              <Zap className="h-4 w-4" />
              <span>Use Smooth Mode (Zero Lag)</span>
            </>
          ) : (
            <>
              <Sparkles className="h-4 w-4" />
              <span>Use Liquid Glass Mode</span>
            </>
          )}
        </button>

        <p className="text-center text-[11px] text-[#71717A]">
          Change anytime in Settings → Appearance &amp; Performance
        </p>
      </div>
    </div>
  );
};
