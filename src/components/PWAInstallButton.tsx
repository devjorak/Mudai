import React, {useState} from 'react';
import {AnimatePresence, motion} from 'motion/react';
import {
  CheckCircle2,
  Download,
  FileText,
  Laptop,
  RefreshCw,
  Share,
  Smartphone,
  WifiOff,
  X,
} from 'lucide-react';
import {useAppUpdate, useOnlineStatus, usePWAInstall} from '../hooks/usePWAInstall';
import {MAC_BACKDROP_TRANSITION} from '../services/macMotion';

export const InstallGuideModal: React.FC<{
  open: boolean;
  onClose: () => void;
  defaultTab?: 'android' | 'desktop' | 'ios';
}> = ({open, onClose, defaultTab = 'android'}) => {
  const [platform, setPlatform] = useState<'android' | 'desktop' | 'ios'>(defaultTab);
  const {isInstallable, install} = usePWAInstall();

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/80 backdrop-blur-md p-4"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="liquid-glass-modal w-full max-w-sm rounded-3xl p-6 space-y-4"
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Smartphone className="h-4 w-4 text-[#E4E4E7]" />
            <h3 className="text-base font-semibold text-[#F4F4F5]">Get Mudai</h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close install guide"
            className="min-h-[40px] min-w-[40px] -mr-2 flex items-center justify-center rounded-xl text-[#94A3B8] hover:text-white"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="liquid-glass-subtle grid grid-cols-3 gap-1 rounded-xl p-1">
          <button
            type="button"
            onClick={() => setPlatform('android')}
            className={`min-h-[34px] rounded-lg text-[11px] font-semibold transition-all ${
              platform === 'android'
                ? 'liquid-glass-accent text-white'
                : 'text-[#94A3B8] hover:text-white'
            }`}
          >
            Android
          </button>
          <button
            type="button"
            onClick={() => setPlatform('desktop')}
            className={`min-h-[34px] rounded-lg text-[11px] font-semibold transition-all ${
              platform === 'desktop'
                ? 'liquid-glass-accent text-white'
                : 'text-[#94A3B8] hover:text-white'
            }`}
          >
            Mac / Win
          </button>
          <button
            type="button"
            onClick={() => setPlatform('ios')}
            className={`min-h-[34px] rounded-lg text-[11px] font-semibold transition-all ${
              platform === 'ios' ? 'liquid-glass-accent text-white' : 'text-[#94A3B8] hover:text-white'
            }`}
          >
            iPhone / iPad
          </button>
        </div>

        {platform === 'android' ? (
          <div className="space-y-3">
            {isInstallable ? (
              <button
                type="button"
                onClick={async () => {
                  const ok = await install();
                  if (ok) onClose();
                }}
                className="liquid-glass-accent min-h-[44px] w-full rounded-xl px-4 text-xs font-semibold text-white inline-flex items-center justify-center gap-2"
              >
                <Download className="h-4 w-4" />
                <span>Install Mudai App</span>
              </button>
            ) : null}
            <ol className="space-y-2 text-xs text-[#CBD5E1] leading-relaxed">
              <li>1. Open Mudai in <strong className="text-white">Chrome</strong> on your Android device.</li>
              <li>2. Tap the <strong className="text-white">menu (⋮)</strong> in the top-right corner.</li>
              <li>3. Tap <strong className="text-white">Install app</strong> or <strong className="text-white">Add to Home screen</strong>.</li>
              <li>4. Launch Mudai fullscreen — updates apply automatically when you reopen.</li>
            </ol>
          </div>
        ) : platform === 'desktop' ? (
          <div className="space-y-3">
            {isInstallable ? (
              <button
                type="button"
                onClick={async () => {
                  const ok = await install();
                  if (ok) onClose();
                }}
                className="liquid-glass-accent min-h-[44px] w-full rounded-xl text-xs font-semibold text-white inline-flex items-center justify-center gap-2"
              >
                <Laptop className="h-4 w-4" />
                <span>Install Desktop App</span>
              </button>
            ) : null}
            <ol className="space-y-2 text-xs text-[#CBD5E1] leading-relaxed">
              <li>1. On <strong className="text-white">Mac (Safari)</strong>: File → <strong className="text-white">Add to Dock</strong>.</li>
              <li>2. On <strong className="text-white">Windows / Mac (Chrome or Edge)</strong>: click the install icon in the address bar.</li>
              <li>3. Runs in its own window with instant online updates.</li>
            </ol>
          </div>
        ) : (
          <ol className="space-y-2.5 text-xs text-[#CBD5E1] leading-relaxed">
            <li>1. Open Mudai in <strong className="text-white">Safari</strong> on your iPhone or iPad.</li>
            <li>2. Tap the <strong className="text-white">Share</strong> button in the toolbar.</li>
            <li>3. Tap <strong className="text-white">Add to Home Screen</strong>.</li>
            <li>4. Launch Mudai fullscreen — future updates push automatically when you reopen.</li>
          </ol>
        )}

        <button
          type="button"
          onClick={onClose}
          className="liquid-glass-subtle min-h-[42px] w-full rounded-xl text-xs font-semibold text-[#F5F7FA] hover:bg-white/10 transition-colors"
        >
          Done
        </button>
      </div>
    </div>
  );
};

export const PWAInstallButton: React.FC<{compact?: boolean; showAlways?: boolean}> = ({
  compact = false,
  showAlways = false,
}) => {
  const {isInstallable, isInstalled, isIOS, isAndroid, install} = usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);

  if (isInstalled) return null;

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={() => void install()}
        className="liquid-glass-accent inline-flex min-h-[42px] items-center justify-center gap-2 rounded-xl px-4 py-2 text-xs font-semibold text-white transition-all active:scale-[0.98] whitespace-nowrap shrink-0"
      >
        <Download className="h-4 w-4" />
        <span>{compact ? 'Install' : 'Install App'}</span>
      </button>
    );
  }

  if (isIOS || showAlways) {
    return (
      <>
        <button
          type="button"
          onClick={() => setShowGuide(true)}
          className="liquid-glass-subtle inline-flex min-h-[42px] items-center justify-center gap-2 rounded-xl px-3.5 py-2 text-xs font-medium text-[#F5F7FA] hover:bg-white/[0.08] transition-colors whitespace-nowrap shrink-0"
        >
          {isIOS ? (
            <Share className="h-3.5 w-3.5 text-[#E4E4E7]" />
          ) : (
            <Smartphone className="h-3.5 w-3.5 text-[#E4E4E7]" />
          )}
          <span>{isIOS ? 'Install on iOS' : compact ? 'Get App' : 'Install iOS / Android'}</span>
        </button>

        <InstallGuideModal
          open={showGuide}
          onClose={() => setShowGuide(false)}
          defaultTab={isAndroid ? 'android' : 'ios'}
        />
      </>
    );
  }

  return null;
};

export const AppUpdateBanner: React.FC = () => {
  const {
    needRefresh,
    updateManifest,
    whatsNewOpen,
    applyAppUpdate,
    dismissUpdate,
    openWhatsNew,
    dismissWhatsNew,
  } = useAppUpdate();

  const updateKindLabel =
    updateManifest.updateType === 'hotfix'
      ? 'Hotfix'
      : updateManifest.updateType === 'feature'
        ? 'Update'
        : 'Release';

  return (
    <>
      <AnimatePresence>
        {needRefresh && (
          <motion.div
            key="ota-banner"
            initial={{opacity: 0, y: -18, scale: 0.96}}
            animate={{opacity: 1, y: 0, scale: 1}}
            exit={{opacity: 0, y: -14, scale: 0.96}}
            transition={{type: 'spring', stiffness: 380, damping: 30}}
            role="status"
            className="fixed top-3 left-1/2 -translate-x-1/2 z-50 w-[calc(100%-1.5rem)] max-w-md"
          >
            <div className="liquid-glass-lens flex items-center justify-between gap-3 rounded-2xl border border-white/20 px-4 py-2.5 shadow-[0_18px_40px_rgba(0,0,0,0.8)]">
              <div className="flex items-center gap-2.5 min-w-0">
                <RefreshCw className="h-4 w-4 shrink-0 text-[#E4E4E7]" />
                <div className="min-w-0">
                  <p className="truncate text-xs font-semibold text-white">
                    Mudai v{updateManifest.appVersion} {updateKindLabel} ready
                  </p>
                  <p className="truncate text-[11px] text-[#A1A1AA]">
                    {updateManifest.releaseNotes}
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={openWhatsNew}
                  className="liquid-glass-subtle min-h-[34px] rounded-xl px-2.5 text-[11px] font-medium text-[#E4E4E7] hover:text-white whitespace-nowrap"
                >
                  Changes
                </button>
                <button
                  type="button"
                  onClick={() => void applyAppUpdate()}
                  className="liquid-glass-accent min-h-[34px] rounded-xl px-3 text-xs font-semibold text-white whitespace-nowrap"
                >
                  Update
                </button>
                <button
                  type="button"
                  onClick={dismissUpdate}
                  aria-label="Dismiss update banner"
                  className="flex min-h-[34px] min-w-[34px] items-center justify-center rounded-xl text-[#94A3B8] hover:text-white"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* What's New / Hotfix Changelog Sheet */}
      <AnimatePresence>
        {whatsNewOpen && (
          <motion.div
            key="whats-new-backdrop"
            initial={{opacity: 0}}
            animate={{opacity: 1}}
            exit={{opacity: 0}}
            transition={MAC_BACKDROP_TRANSITION}
            className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/78 backdrop-blur-md p-4"
            onClick={dismissWhatsNew}
          >
            <motion.div
              initial={{opacity: 0, y: 20, scale: 0.94, filter: 'blur(6px)'}}
              animate={{opacity: 1, y: 0, scale: 1, filter: 'blur(0px)'}}
              exit={{opacity: 0, y: 14, scale: 0.95, filter: 'blur(4px)'}}
              transition={{type: 'spring', stiffness: 360, damping: 30}}
              onClick={(e) => e.stopPropagation()}
              className="liquid-glass-modal w-full max-w-md rounded-[28px] p-6 space-y-4"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="font-mono text-[11px] text-[#A1A1AA] tabular-nums">
                    v{updateManifest.appVersion} · {updateKindLabel}
                    {updateManifest.publishedAt ? ` · ${updateManifest.publishedAt}` : ''}
                  </p>
                  <h3 className="mt-1 text-base font-bold tracking-tight text-[#F5F7FA]">
                    {updateManifest.releaseTitle}
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={dismissWhatsNew}
                  aria-label="Close release notes"
                  className="flex min-h-[38px] min-w-[38px] -mr-2 -mt-1 items-center justify-center rounded-xl text-[#A1A1AA] hover:text-white"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>

              {updateManifest.releaseNotes && (
                <p className="text-xs leading-relaxed text-[#A1A1AA]">
                  {updateManifest.releaseNotes}
                </p>
              )}

              <div className="border-t border-white/10 pt-3.5 space-y-2.5">
                <p className="flex items-center gap-1.5 text-xs font-semibold text-[#E4E4E7]">
                  <FileText className="h-3.5 w-3.5 text-[#A1A1AA]" />
                  <span>What changed</span>
                </p>
                <ul className="space-y-2 max-h-60 overflow-y-auto pr-1">
                  {updateManifest.changes.map((entry, idx) => (
                    <li
                      key={`${idx}_${entry.slice(0, 16)}`}
                      className="flex items-start gap-2.5 text-xs leading-relaxed text-[#D4D4D8]"
                    >
                      <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-white/75" />
                      <span>{entry}</span>
                    </li>
                  ))}
                </ul>
              </div>

              <div className="flex items-center gap-2 pt-1">
                {needRefresh ? (
                  <>
                    <button
                      type="button"
                      onClick={dismissWhatsNew}
                      className="liquid-glass-subtle min-h-[42px] flex-1 rounded-xl text-xs font-medium text-[#D4D4D8] hover:text-white"
                    >
                      Later
                    </button>
                    <button
                      type="button"
                      onClick={() => void applyAppUpdate()}
                      className="liquid-glass-accent min-h-[42px] flex-1 rounded-xl text-xs font-semibold text-white inline-flex items-center justify-center gap-1.5"
                    >
                      <RefreshCw className="h-3.5 w-3.5" />
                      <span>Install {updateKindLabel}</span>
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    onClick={dismissWhatsNew}
                    className="liquid-glass-accent min-h-[42px] w-full rounded-xl text-xs font-semibold text-white"
                  >
                    Got it
                  </button>
                )}
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </>
  );
};

export const OfflineIndicator: React.FC<{onOpenDownloads?: () => void}> = ({
  onOpenDownloads,
}) => {
  const isOnline = useOnlineStatus();
  if (isOnline) return null;

  return (
    <button
      type="button"
      onClick={onOpenDownloads}
      role="status"
      className="liquid-glass-lens fixed top-3 left-1/2 -translate-x-1/2 z-50 flex items-center gap-2 rounded-xl px-3.5 py-2 text-xs font-medium text-[#E4E4E7] hover:text-white transition-colors"
    >
      <WifiOff className="h-3.5 w-3.5 shrink-0" />
      <span className="whitespace-nowrap">Offline · Open Downloads</span>
    </button>
  );
};
