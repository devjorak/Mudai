import React, {useEffect, useRef, useState} from 'react';

interface SplashScreenProps {
  onDone: () => void;
}

export const SplashScreen: React.FC<SplashScreenProps> = ({onDone}) => {
  const [phase, setPhase] = useState<'visible' | 'exit'>('visible');
  const onDoneRef = useRef(onDone);
  onDoneRef.current = onDone;

  useEffect(() => {
    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

    const exitTimer = window.setTimeout(() => setPhase('exit'), prefersReduced ? 420 : 850);
    const doneTimer = window.setTimeout(
      () => onDoneRef.current(),
      prefersReduced ? 600 : 1150,
    );

    return () => {
      window.clearTimeout(exitTimer);
      window.clearTimeout(doneTimer);
    };
  }, []);

  const handleSkip = () => {
    setPhase('exit');
    window.setTimeout(() => onDoneRef.current(), 140);
  };

  return (
    <div
      role="status"
      aria-label="Opening Mudai"
      onClick={handleSkip}
      className={`fixed inset-0 z-[100] flex flex-col items-center justify-center bg-[#050507] text-[#F4F4F5] cursor-pointer select-none transition-opacity duration-300 ease-out ${
        phase === 'exit' ? 'opacity-0 pointer-events-none' : 'opacity-100'
      }`}
    >
      <div
        className={`flex flex-col items-center transition-all duration-300 ease-out ${
          phase === 'visible' ? 'opacity-100 scale-100' : 'opacity-0 scale-105'
        }`}
      >
        <div className="h-28 w-28 sm:h-32 sm:w-32 overflow-hidden rounded-[26px] bg-[#F7F6F2] shadow-[0_18px_48px_rgba(0,0,0,0.85)] ring-1 ring-white/20">
          <img
            src="/src/assets/images/mudai_logo_1795991004306.jpg"
            alt="Mudai logo"
            className="h-full w-full object-cover"
          />
        </div>

        <h1 className="mt-5 text-2xl sm:text-3xl font-bold tracking-tight liquid-text-shimmer-silver">
          Mudai
        </h1>
      </div>
    </div>
  );
};
