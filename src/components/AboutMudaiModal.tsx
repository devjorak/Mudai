import React, {useMemo} from 'react';
import {AnimatePresence, motion} from 'motion/react';
import {
  Cookie,
  Download,
  ExternalLink,
  FileText,
  KeyRound,
  Mail,
  RefreshCw,
  Smartphone,
  X,
} from 'lucide-react';
import {useApp} from '../context/AppContext';
import {useAppUpdate} from '../hooks/usePWAInstall';
import {createMacAppMotion, MAC_BACKDROP_TRANSITION} from '../services/macMotion';
import {
  ANDROID_APK_URL,
  APP_VERSION,
  GITHUB_PROFILE_URL,
  getCookieCheckoutUrl,
} from '../services/supportService';

interface AboutMudaiModalProps {
  open: boolean;
  onClose: () => void;
  onOpenShop: (tab?: 'buy' | 'redeem') => void;
}

const EASE_FLOW = [0.22, 1, 0.36, 1] as const;

export const AboutMudaiModal: React.FC<AboutMudaiModalProps> = ({
  open,
  onClose,
  onOpenShop,
}) => {
  const {profile, notify} = useApp();
  const {checkingUpdate, needRefresh, checkForAppUpdate, applyAppUpdate, openWhatsNew} =
    useAppUpdate();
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

            {/* Developer Info (clean single link on devjorak) */}
            <motion.div
              initial={{opacity: 0, y: 8}}
              animate={{opacity: 1, y: 0}}
              transition={{duration: 0.28, delay: 0.08, ease: EASE_FLOW}}
              className="border-t border-white/10 pt-4 space-y-2.5 text-xs"
            >
              <div className="flex items-center justify-between gap-3">
                <span className="text-[#71717A]">Developer</span>
                <a
                  href={GITHUB_PROFILE_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="liquid-hover-group inline-flex items-center gap-1.5 font-semibold text-[#F5F7FA] hover:text-white transition-colors"
                >
                  <span className="liquid-hover-glow">devjorak</span>
                  <ExternalLink className="h-3 w-3 text-[#71717A]" />
                </a>
              </div>
              <div className="flex items-center justify-between gap-3">
                <span className="text-[#71717A]">Release</span>
                <span className="font-mono text-[#D4D4D8] tabular-nums">
                  v{APP_VERSION} · OTA Updates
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

                <a
                  href="mailto:ludusiouspaichnidi@gmail.com?subject=Mudai%20App%20Feedback"
                  className="liquid-glass-subtle min-h-[40px] rounded-xl px-3 text-xs font-medium text-[#E4E4E7] hover:text-white inline-flex items-center justify-center gap-1.5 transition-colors"
                >
                  <Mail className="h-3.5 w-3.5 text-[#D4D4D8]" />
                  <span>Email Dev</span>
                </a>
              </div>

              <a
                href={ANDROID_APK_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="liquid-glass-subtle w-full min-h-[40px] rounded-xl px-4 text-xs font-medium text-[#E4E4E7] hover:text-white inline-flex items-center justify-center gap-1.5 transition-colors"
              >
                <Download className="h-3.5 w-3.5" />
                <span>Download Android APK</span>
              </a>

              <div className="grid grid-cols-2 gap-2">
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

                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    openWhatsNew();
                  }}
                  className="liquid-glass-subtle min-h-[40px] rounded-xl px-3 text-xs font-medium text-[#E4E4E7] hover:text-white inline-flex items-center justify-center gap-1.5 transition-colors"
                >
                  <FileText className="h-3.5 w-3.5 text-[#A1A1AA]" />
                  <span>What&apos;s New</span>
                </button>
              </div>
            </motion.div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
