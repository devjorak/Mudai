import React, {useEffect, useRef, useState} from 'react';
import {motion} from 'motion/react';
import mudaiLogoImg from '../assets/images/mudai_logo_1795991004306.jpg';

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

    const exitTimer = window.setTimeout(() => setPhase('exit'), prefersReduced ? 450 : 980);
    const doneTimer = window.setTimeout(
      () => onDoneRef.current(),
      prefersReduced ? 650 : 1320,
    );

    return () => {
      window.clearTimeout(exitTimer);
      window.clearTimeout(doneTimer);
    };
  }, []);

  const handleSkip = () => {
    setPhase('exit');
    window.setTimeout(() => onDoneRef.current(), 160);
  };

  return (
    <motion.div
      role="status"
      aria-label="Opening Mudai"
      onClick={handleSkip}
      initial={{opacity: 1}}
      animate={{opacity: phase === 'exit' ? 0 : 1}}
      transition={{duration: 0.34, ease: [0.22, 1, 0.36, 1]}}
      className={`fixed inset-0 z-[100] flex flex-col items-center justify-center bg-[#000000] text-[#F5F7FA] cursor-pointer select-none ${
        phase === 'exit' ? 'pointer-events-none' : ''
      }`}
    >
      <motion.div
        initial={{opacity: 0, scale: 0.86, y: 10, filter: 'blur(8px)'}}
        animate={
          phase === 'exit'
            ? {opacity: 0, scale: 1.06, y: -4, filter: 'blur(6px)'}
            : {opacity: 1, scale: 1, y: 0, filter: 'blur(0px)'}
        }
        transition={{
          type: 'spring',
          stiffness: 300,
          damping: 26,
          mass: 0.85,
          opacity: {duration: 0.28},
          filter: {duration: 0.32},
        }}
        className="flex flex-col items-center"
      >
        <div className="h-28 w-28 sm:h-32 sm:w-32 overflow-hidden rounded-[28px] bg-[#F7F6F2] shadow-[0_24px_56px_rgba(0,0,0,0.92),0_0_40px_-8px_rgba(255,255,255,0.22)] ring-1 ring-white/25">
          <img
            src={mudaiLogoImg}
            alt="Mudai logo"
            className="h-full w-full object-cover"
          />
        </div>

        <h1 className="mt-5 text-2xl sm:text-3xl font-bold tracking-tight liquid-text-shimmer-silver">
          Mudai
        </h1>
      </motion.div>
    </motion.div>
  );
};
