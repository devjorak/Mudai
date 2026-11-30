import React, {useMemo} from 'react';
import {AnimatePresence, motion} from 'motion/react';
import {
  Cookie,
  ExternalLink,
  KeyRound,
  Mail,
  RefreshCw,
  Smartphone,
  X,
} from 'lucide-react';
import {useApp} from '../context/AppContext';
import {useAppUpdate} from '../hooks/usePWAInstall';
import {createMacAppMotion, MAC_BACKDROP_TRANSITION} from '../services/macMotion';
import {APP_VERSION, getCookieCheckoutUrl} from '../services/supportService';

interface AboutMudaiModalProps {
  open: boolean;
  onClose: () => void;
  onOpenShop: (tab?: 'buy' | 'redeem') => void;
}

const EASE_FLOW = [0.22, 1, 0.36, 1] as const;

const GitHubGlyph: React.FC<{className?: string}> = ({className = 'h-3.5 w-3.5'}) => (
  <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" className={className}>
    <path d="M12 2C6.477 2 2 6.484 2 12.017c0 4.425 2.865 8.18 6.839 9.504.5.092.682-.217.682-.483 0-.237-.008-.868-.013-1.703-2.782.605-3.369-1.343-3.369-1.343-.454-1.158-1.11-1.466-1.11-1.466-.908-.62.069-.608.069-.608 1.003.07 1.53 1.032 1.53 1.032.892 1.53 2.341 1.088 2.91.832.092-.647.35-1.088.636-1.338-2.22-.253-4.555-1.113-4.555-4.951 0-1.093.39-1.988 1.029-2.688-.103-.253-.446-1.272.098-2.65 0 0 .84-.27 2.75 1.026A9.564 9.564 0 0 1 12 6.844a9.59 9.59 0 0 1 2.504.337c1.909-1.296 2.747-1.027 2.747-1.027.546 1.379.202 2.398.1 2.651.64.7 1.028 1.595 1.028 2.688 0 3.848-2.339 4.695-4.566 4.943.359.309.678.92.678 1.855 0 1.338-.012 2.419-.012 2.747 0 .268.18.58.688.482A10.02 10.02 0 0 0 22 12.017C22 6.484 17.522 2 12 2Z" />
  </svg>
);

export const AboutMudaiModal: React.FC<AboutMudaiModalProps> = ({
  open,
  onClose,
  onOpenShop,
}) => {
  const {profile, notify} = useApp();
  const {checkingUpdate, needRefresh, checkForAppUpdate, applyAppUpdate} = useAppUpdate();
  const isSupporter = Boolean(profile.isAdFree || profile.cookieSupporter);
  const koFiUrl = getCookieCheckoutUrl();
  const macMotion = useMemo(() => createMacAppMotion(0.88), [open]);

  const handleCheckUpdate = async () => {
    const result = await checkForAppUpdate();
    if (result === 'update_found') {
      notify('A new Mudai update is ready to install!', 'success');
    } else if (result === 'offline') {
      notify('You are offline. Reconnect to check for app updates.', 'neutral');
    } else {
      notify(`Mudai Version ${APP_VERSION} is up to date.`, 'success');
    }
  };

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{opacity: 0}}
          animate={{opacity: 1}}
          exit={{opacity: 0}}
          transition={MAC_BACKDROP_TRANSITION}
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/78 backdrop-blur-md p-4"
          onClick={onClose}
        >
          <motion.div
            {...macMotion}
            onClick={(e) => e.stopPropagation()}
            className="liquid-glass-modal w-full max-w-sm rounded-[30px] p-6 space-y-5 max-h-[90vh] overflow-y-auto will-change-transform"
          >
            {/* Close Button Row */}
            <div className="flex items-center justify-between">
              <span className="font-mono text-[11px] text-[#71717A] tabular-nums">
                Version {APP_VERSION}
              </span>
              <motion.button
                type="button"
                whileTap={{scale: 0.9}}
                onClick={onClose}
                aria-label="Close about Mudai"
                className="flex min-h-[38px] min-w-[38px] -mr-2 items-center justify-center rounded-xl text-[#A1A1AA] hover:text-white transition-colors"
              >
                <X className="h-5 w-5" />
              </motion.button>
            </div>

            {/* Big App Icon + Description */}
            <motion.div
              initial={{opacity: 0, y: 8}}
              animate={{opacity: 1, y: 0}}
              transition={{duration: 0.28, delay: 0.04, ease: EASE_FLOW}}
              className="flex flex-col items-center text-center space-y-3.5 pt-1"
            >
              <motion.div
                whileHover={{scale: 1.04}}
                transition={{type: 'spring', stiffness: 380, damping: 24}}
                className="liquid-hover-group liquid-glass-interactive relative h-24 w-24 overflow-hidden rounded-[26px] p-0.5 shadow-[0_20px_48px_-12px_rgba(0,0,0,0.9),0_0_32px_-8px_rgba(255,255,255,0.18)]"
              >
                <span aria-hidden="true" className="liquid-cover-sheen" />
                <img
                  src="/src/assets/images/mudai_logo_1795991004306.jpg"
                  alt="Mudai App Icon"
                  className="h-full w-full rounded-[24px] object-cover"
                />
              </motion.div>

              <div className="space-y-1.5">
                <h2 className="text-xl font-bold tracking-tight liquid-text-shimmer-silver">Mudai</h2>
                <p className="text-xs text-[#A1A1AA] leading-relaxed max-w-[260px] mx-auto">
                  A manhwa and manga reader with a dark mode, offline chapters, and sync.
                </p>
              </div>
            </motion.div>

            {/* Developer Info */}
            <motion.div
              initial={{opacity: 0, y: 8}}
              animate={{opacity: 1, y: 0}}
              transition={{duration: 0.28, delay: 0.08, ease: EASE_FLOW}}
              className="border-t border-white/10 pt-4 space-y-2.5 text-xs"
            >
              <div className="flex items-center justify-between gap-3">
                <span className="text-[#71717A]">Developer</span>
                <a
                  href="https://github.com/devjorak"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="liquid-hover-group inline-flex items-center gap-1.5 font-semibold text-[#F5F7FA] hover:text-white transition-colors"
                >
                  <GitHubGlyph className="h-3.5 w-3.5 text-[#D4D4D8]" />
                  <span className="liquid-hover-glow">devjorak</span>
                  <ExternalLink className="h-3 w-3 text-[#71717A]" />
                </a>
              </div>
              <div className="flex items-center justify-between gap-3">
                <span className="text-[#71717A]">GitHub</span>
                <a
                  href="https://github.com/devjorak"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="font-mono text-[11px] text-[#E4E4E7] hover:text-white underline-offset-2 hover:underline truncate max-w-[200px]"
                >
                  github.com/devjorak
                </a>
              </div>
              <div className="flex items-center justify-between gap-3">
                <span className="text-[#71717A]">Release</span>
                <span className="font-mono text-[#D4D4D8] tabular-nums">
                  v{APP_VERSION} · PWA Ready
                </span>
              </div>
              <div className="flex items-center justify-between gap-3">
                <span className="text-[#71717A]">Contact</span>
                <a
                  href="mailto:ludusiouspaichnidi@gmail.com"
                  className="font-mono text-[11px] text-[#E4E4E7] hover:text-white underline-offset-2 hover:underline truncate max-w-[200px]"
                >
                  ludusiouspaichnidi@gmail.com
                </a>
              </div>
            </motion.div>

            {/* Links & Actions */}
            <motion.div
              initial={{opacity: 0, y: 8}}
              animate={{opacity: 1, y: 0}}
              transition={{duration: 0.28, delay: 0.12, ease: EASE_FLOW}}
              className="border-t border-white/10 pt-4 space-y-2"
            >
              <a
                href={koFiUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="liquid-cookie-btn min-h-[44px] w-full rounded-2xl px-4 text-xs font-bold inline-flex items-center justify-center gap-2 transition-all active:scale-[0.98]"
              >
                <Cookie className="h-4 w-4" />
                <span>{isSupporter ? 'Support Again on Ko-fi' : 'Buy Me a Cookie on Ko-fi'}</span>
                <ExternalLink className="h-3.5 w-3.5" />
              </a>

              <div className="grid grid-cols-2 gap-2">
                <a
                  href="https://github.com/devjorak"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="liquid-glass-subtle min-h-[40px] rounded-xl px-3 text-xs font-medium text-[#E4E4E7] hover:text-white inline-flex items-center justify-center gap-1.5 transition-colors"
                >
                  <GitHubGlyph className="h-3.5 w-3.5 text-[#E4E4E7]" />
                  <span>GitHub</span>
                </a>

                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenShop('redeem');
                  }}
                  className="liquid-glass-subtle min-h-[40px] rounded-xl px-3 text-xs font-medium text-[#E4E4E7] hover:text-white inline-flex items-center justify-center gap-1.5 transition-colors"
                >
                  <KeyRound className="h-3.5 w-3.5 text-amber-300" />
                  <span>Redeem Code</span>
                </button>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <a
                  href="mailto:ludusiouspaichnidi@gmail.com?subject=Mudai%20App%20Feedback"
                  className="liquid-glass-subtle min-h-[40px] rounded-xl px-3 text-xs font-medium text-[#A1A1AA] hover:text-white inline-flex items-center justify-center gap-1.5 transition-colors"
                >
                  <Mail className="h-3.5 w-3.5" />
                  <span>Email Dev</span>
                </a>

                {needRefresh ? (
                  <button
                    type="button"
                    onClick={() => void applyAppUpdate()}
                    className="min-h-[40px] rounded-xl bg-white px-3 text-xs font-semibold text-black hover:bg-zinc-200 inline-flex items-center justify-center gap-1.5 transition-colors"
                  >
                    <RefreshCw className="h-3.5 w-3.5" />
                    <span>Apply Update</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={checkingUpdate}
                    onClick={() => void handleCheckUpdate()}
                    className="liquid-glass-subtle min-h-[40px] rounded-xl px-3 text-xs font-medium text-[#A1A1AA] hover:text-white disabled:opacity-60 inline-flex items-center justify-center gap-1.5 transition-colors"
                  >
                    <Smartphone className="h-3.5 w-3.5" />
                    <span>{checkingUpdate ? 'Checking...' : 'Check Updates'}</span>
                  </button>
                )}
              </div>
            </motion.div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
