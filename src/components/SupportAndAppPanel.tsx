import React, {useState} from 'react';
import {AnimatePresence, motion} from 'motion/react';
import {
  AlertCircle,
  Check,
  Cookie,
  Download,
  ExternalLink,
  FileText,
  KeyRound,
  RefreshCw,
  Smartphone,
  Sparkles,
  X,
} from 'lucide-react';
import {useApp} from '../context/AppContext';
import {useAppUpdate, usePWAInstall} from '../hooks/usePWAInstall';
import {
  COOKIE_CURRENCIES,
  COOKIE_CURRENCY_LIST,
  detectDefaultCurrency,
  getCookieCheckoutUrl,
  normalizePromoCode,
  savePreferredCurrency,
  type CookieCurrencyCode,
} from '../services/supportService';
import {InstallGuideModal} from './PWAInstallButton';

interface SupportAndAppPanelProps {
  onOpenShop?: (initialTab?: 'buy' | 'redeem') => void;
  onOpenAuth?: () => void;
}

export const SupportAndAppPanel: React.FC<SupportAndAppPanelProps> = ({
  onOpenShop,
  onOpenAuth,
}) => {
  const {user, profile, redeemCookieCode, notify} = useApp();
  const {isInstallable, isInstalled, isAndroid, install} = usePWAInstall();
  const {
    appVersion,
    needRefresh,
    checkingUpdate,
    lastResult,
    checkForAppUpdate,
    applyAppUpdate,
    openWhatsNew,
  } = useAppUpdate();

  const isSupporter = Boolean(profile.isAdFree || profile.cookieSupporter);
  const isGuest = !user || user.isAnonymous;

  const [currencyCode, setCurrencyCode] = useState<CookieCurrencyCode>(() =>
    detectDefaultCurrency(),
  );
  const [cookieModalOpen, setCookieModalOpen] = useState(false);
  const [installGuideOpen, setInstallGuideOpen] = useState(false);
  const [codeInput, setCodeInput] = useState('');
  const [redeeming, setRedeeming] = useState(false);
  const [redeemFeedback, setRedeemFeedback] = useState<{
    tone: 'success' | 'error';
    message: string;
  } | null>(null);

  const currency = COOKIE_CURRENCIES[currencyCode];
  const checkoutUrl = getCookieCheckoutUrl();

  const handleCurrencyChange = (next: CookieCurrencyCode) => {
    setCurrencyCode(next);
    savePreferredCurrency(next);
  };

  const handleCheckUpdate = async () => {
    const result = await checkForAppUpdate();
    if (result === 'update_found') {
      notify('A new Mudai update is ready to install!', 'success');
    } else if (result === 'offline') {
      notify('You are offline. Reconnect to check for app updates.', 'neutral');
    } else {
      notify(`Mudai Version ${appVersion} is up to date.`, 'success');
    }
  };

  const handleInlineRedeem = async (e: React.FormEvent) => {
    e.preventDefault();
    if (redeeming) return;
    setRedeemFeedback(null);
    setRedeeming(true);
    try {
      const result = await redeemCookieCode(codeInput);
      setRedeemFeedback({
        tone: result.ok ? 'success' : 'error',
        message: result.message,
      });
      if (result.ok) {
        setCodeInput('');
      }
    } finally {
      setRedeeming(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Support Mudai: Buy Me a Cookie */}
      <section className="liquid-glass rounded-3xl p-5 sm:p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-base font-semibold text-[#F4F4F5] flex items-center gap-2">
              <Cookie className="h-4 w-4 text-amber-400 liquid-icon-glow-gold" />
              <span>Support Mudai</span>
            </h3>
            <p className="mt-0.5 text-xs text-[#A1A1AA]">
              Buy a Golden Cookie on Ko-fi to receive an instant email code for permanent Ad-Free
              reading.
            </p>
          </div>
          {isSupporter && (
            <span className="inline-flex items-center gap-1.5 font-mono text-xs font-semibold">
              <Sparkles className="h-3.5 w-3.5 text-amber-300 liquid-icon-glow-gold" />
              <span className="liquid-text-shimmer-gold">Cookie Supporter</span>
            </span>
          )}
        </div>

        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {/* Account Perks Card */}
          <div className="liquid-glass-subtle rounded-2xl p-4 flex flex-col justify-between gap-4">
            <div className="space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <p className="text-sm font-semibold text-[#F4F4F5]">Reader Account Tier</p>
                <span
                  className={`font-mono text-xs font-semibold tabular-nums ${
                    isSupporter ? 'liquid-text-shimmer-gold' : 'text-[#D4D4D8]'
                  }`}
                >
                  {isSupporter ? 'Cookie Supporter' : isGuest ? 'Guest' : 'Signed In'}
                </span>
              </div>
              <p className="text-xs text-[#A1A1AA] leading-relaxed">
                {isSupporter
                  ? 'Thank you for supporting Mudai! Your Cookie Supporter status is active across your synced devices.'
                  : isGuest
                    ? 'You are reading in Guest mode. Sign in with Google, Apple, or Email to sync your library, streak, and Cookie status across devices.'
                    : 'Your library, reading streaks, and friends are synced with your Mudai account.'}
              </p>
            </div>

            {isGuest && onOpenAuth && !isSupporter && (
              <button
                type="button"
                onClick={onOpenAuth}
                className="liquid-glass-accent min-h-[40px] w-full rounded-xl px-3.5 text-xs font-semibold text-white transition-all"
              >
                Sign In / Create Account
              </button>
            )}
          </div>

          {/* Warm Colorful Buy Me a Cookie Card (₱128 PHP / Auto-localized USD, EUR, etc.) */}
          <div className="liquid-cookie-card rounded-2xl p-4 flex flex-col justify-between gap-4">
            <div className="space-y-3">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <p className="text-sm font-bold flex items-center gap-1.5">
                    <Cookie className="h-4 w-4 text-amber-400 liquid-icon-glow-gold" />
                    <span className="liquid-text-shimmer-gold">Buy Me a Cookie</span>
                  </p>
                  <p className="text-[11px] text-amber-200/75">
                    {currency.region} · Auto-converted currency
                  </p>
                </div>

                <label className="liquid-glass-subtle inline-flex items-center rounded-lg border-amber-400/25 px-2 py-1 text-xs">
                  <span className="sr-only">Currency</span>
                  <select
                    aria-label="Cookie support currency"
                    value={currencyCode}
                    onChange={(e) => handleCurrencyChange(e.target.value as CookieCurrencyCode)}
                    className="bg-transparent font-mono text-xs font-semibold text-amber-200 focus:outline-none cursor-pointer"
                  >
                    {COOKIE_CURRENCY_LIST.map((opt) => (
                      <option key={opt.code} value={opt.code} className="bg-[#0B0D12] text-white">
                        {opt.code} ({opt.formatted})
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              <div className="flex items-baseline gap-2">
                <span className="font-mono text-2xl font-bold tabular-nums liquid-text-shimmer-gold">
                  {currency.formatted}
                </span>
                <span className="font-mono text-xs text-amber-200/70">
                  {currency.code} · one-time treat
                </span>
              </div>

              <p className="text-xs text-amber-100/80 leading-relaxed">
                Purchase on Ko-fi to receive a unique{' '}
                <span className="font-mono font-semibold text-[#FEF3C7]">MUDAI-…</span> code by
                email, then redeem it in Shop &gt; Redeem Code for permanent Ad-Free Cookie access.
              </p>
            </div>

            <div className="pt-1 flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
              {isSupporter ? (
                <button
                  type="button"
                  onClick={() => (onOpenShop ? onOpenShop('buy') : setCookieModalOpen(true))}
                  className="liquid-glass-subtle min-h-[40px] w-full rounded-xl border-amber-400/35 bg-amber-400/15 px-3.5 text-xs font-semibold hover:bg-amber-400/20 transition-colors inline-flex items-center justify-center gap-2"
                >
                  <Check className="h-3.5 w-3.5 text-amber-300 liquid-icon-glow-gold" />
                  <span className="liquid-text-shimmer-gold">Cookie Supporter · Active</span>
                </button>
              ) : (
                <>
                  <a
                    href={checkoutUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="liquid-cookie-btn min-h-[40px] flex-1 rounded-xl px-3.5 text-xs font-bold transition-all active:scale-[0.98] inline-flex items-center justify-center gap-1.5"
                  >
                    <Cookie className="h-3.5 w-3.5" />
                    <span>Buy on Ko-fi · {currency.formatted}</span>
                    <ExternalLink className="h-3 w-3" />
                  </a>
                  <button
                    type="button"
                    onClick={() => (onOpenShop ? onOpenShop('redeem') : setCookieModalOpen(true))}
                    className="liquid-glass-subtle min-h-[40px] rounded-xl border-amber-400/30 px-3.5 text-xs font-semibold text-amber-100 hover:bg-amber-400/15 transition-colors inline-flex items-center justify-center gap-1.5 shrink-0"
                  >
                    <KeyRound className="h-3.5 w-3.5 text-amber-300" />
                    <span>Redeem Code</span>
                  </button>
                </>
              )}
            </div>
          </div>
        </div>
      </section>

      {/* Downloadable iOS & Android App + Future OTA Push Updates */}
      <section className="liquid-glass rounded-3xl p-5 sm:p-6 space-y-4">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <Smartphone className="h-4 w-4 text-[#E4E4E7]" />
              <h3 className="text-base font-semibold text-[#F4F4F5]">
                Download App &amp; Updates
              </h3>
              <span className="font-mono text-xs text-[#71717A] tabular-nums">v{appVersion}</span>
            </div>
            <p className="text-xs text-[#A1A1AA] leading-relaxed max-w-xl">
              {isInstalled
                ? 'Installed as a standalone app. Whenever a new Mudai release is pushed, you will get an instant in-app update prompt.'
                : 'Install Mudai on iOS or Android for a fullscreen native feel, offline chapter reading, and automatic future updates.'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {!isInstalled && (
              <button
                type="button"
                onClick={() => {
                  if (isInstallable) {
                    void install();
                  } else {
                    setInstallGuideOpen(true);
                  }
                }}
                className="liquid-glass-accent inline-flex min-h-[42px] items-center gap-2 rounded-xl px-4 text-xs font-semibold text-white transition-all active:scale-[0.98] whitespace-nowrap"
              >
                <Download className="h-3.5 w-3.5" />
                <span>{isInstallable ? 'Install App' : 'iOS & Android Install'}</span>
              </button>
            )}

            {needRefresh ? (
              <button
                type="button"
                onClick={() => void applyAppUpdate()}
                className="inline-flex min-h-[42px] items-center gap-2 rounded-xl bg-white px-4 text-xs font-semibold text-black hover:bg-zinc-200 transition-colors whitespace-nowrap"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                <span>Apply New Update</span>
              </button>
            ) : (
              <button
                type="button"
                disabled={checkingUpdate}
                onClick={() => void handleCheckUpdate()}
                className="liquid-glass-subtle inline-flex min-h-[42px] items-center gap-2 rounded-xl px-4 text-xs font-semibold text-[#F4F4F5] hover:bg-white/[0.08] disabled:opacity-60 transition-colors whitespace-nowrap"
              >
                <RefreshCw className={`h-3.5 w-3.5 text-[#E4E4E7] ${checkingUpdate ? 'animate-spin' : ''}`} />
                <span>
                  {checkingUpdate
                    ? 'Checking...'
                    : lastResult === 'up_to_date'
                      ? 'Up to Date'
                      : 'Check for Updates'}
                </span>
              </button>
            )}

            <button
              type="button"
              onClick={openWhatsNew}
              className="liquid-glass-subtle inline-flex min-h-[42px] items-center gap-2 rounded-xl px-3.5 text-xs font-medium text-[#D4D4D8] hover:text-white hover:bg-white/[0.08] transition-colors whitespace-nowrap"
            >
              <FileText className="h-3.5 w-3.5" />
              <span>What&apos;s New</span>
            </button>
          </div>
        </div>
      </section>

      {/* Install Guide Modal (iOS & Android) */}
      <InstallGuideModal
        open={installGuideOpen}
        onClose={() => setInstallGuideOpen(false)}
        defaultTab={isAndroid ? 'android' : 'ios'}
      />

      {/* Fallback Buy Me a Cookie & Redeem Code Modal */}
      <AnimatePresence>
        {cookieModalOpen && (
          <motion.div
            initial={{opacity: 0}}
            animate={{opacity: 1}}
            exit={{opacity: 0}}
            className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/75 backdrop-blur-md p-4"
            onClick={() => setCookieModalOpen(false)}
          >
            <motion.div
              initial={{opacity: 0, y: 24, scale: 0.96}}
              animate={{opacity: 1, y: 0, scale: 1}}
              exit={{opacity: 0, y: 18, scale: 0.96}}
              transition={{type: 'spring', stiffness: 400, damping: 34}}
              onClick={(e) => e.stopPropagation()}
              className="liquid-glass-modal w-full max-w-sm rounded-3xl p-6 space-y-5"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Cookie className="h-5 w-5 text-amber-400 liquid-icon-glow-gold" />
                  <h3 className="text-base font-semibold liquid-text-shimmer-gold">Golden Cookie</h3>
                </div>
                <button
                  type="button"
                  onClick={() => setCookieModalOpen(false)}
                  aria-label="Close cookie support modal"
                  className="flex min-h-[40px] min-w-[40px] -mr-2 items-center justify-center rounded-xl text-[#94A3B8] hover:text-white"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>

              <div className="liquid-cookie-card rounded-2xl p-4 space-y-2">
                <div className="flex items-baseline justify-between gap-2">
                  <span className="text-xs font-medium text-amber-100">1× Golden Cookie Pass</span>
                  <span className="font-mono text-xl font-bold text-[#FEF3C7] tabular-nums">
                    {currency.formatted} {currency.code}
                  </span>
                </div>
                <p className="text-[11px] text-amber-100/80 leading-relaxed">
                  Buy on Ko-fi and we&apos;ll automatically email your unique{' '}
                  <span className="font-mono font-semibold text-[#FEF3C7]">MUDAI-…</span> code to
                  unlock permanent Ad-Free reading.
                </p>
              </div>

              <a
                href={checkoutUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="liquid-cookie-btn min-h-[44px] w-full rounded-xl px-4 text-xs font-bold inline-flex items-center justify-center gap-2"
              >
                <span>Buy Me a Cookie on Ko-fi ({currency.formatted})</span>
                <ExternalLink className="h-4 w-4" />
              </a>

              {!isSupporter && (
                <form onSubmit={handleInlineRedeem} className="space-y-2.5 border-t border-white/10 pt-4">
                  <label
                    htmlFor="panel-promo-code"
                    className="block text-xs font-semibold text-[#E4E4E7]"
                  >
                    Redeem Emailed Code
                  </label>
                  <input
                    id="panel-promo-code"
                    type="text"
                    value={codeInput}
                    onChange={(e) => {
                      setCodeInput(normalizePromoCode(e.target.value));
                      if (redeemFeedback) setRedeemFeedback(null);
                    }}
                    placeholder="MUDAI-XXXXXXXXXX"
                    autoComplete="off"
                    autoCapitalize="characters"
                    spellCheck={false}
                    maxLength={32}
                    className="w-full min-h-[42px] rounded-xl border border-white/15 bg-black/50 px-3 font-mono text-xs font-semibold tracking-wider text-[#FEF3C7] placeholder:text-[#52525B] focus:border-amber-400/60 focus:outline-none"
                  />
                  {redeemFeedback && (
                    <div
                      className={`rounded-xl px-3 py-2 text-[11px] flex items-start gap-2 ${
                        redeemFeedback.tone === 'success'
                          ? 'bg-emerald-500/15 border border-emerald-400/30 text-emerald-200'
                          : 'bg-rose-500/15 border border-rose-400/30 text-rose-200'
                      }`}
                    >
                      {redeemFeedback.tone === 'success' ? (
                        <Check className="h-3.5 w-3.5 shrink-0 mt-0.5" />
                      ) : (
                        <AlertCircle className="h-3.5 w-3.5 shrink-0 mt-0.5" />
                      )}
                      <span>{redeemFeedback.message}</span>
                    </div>
                  )}
                  <button
                    type="submit"
                    disabled={redeeming || !codeInput.trim()}
                    className="liquid-glass-subtle min-h-[40px] w-full rounded-xl px-4 text-xs font-semibold text-[#FEF3C7] hover:bg-white/[0.08] disabled:opacity-50 transition-colors"
                  >
                    {redeeming ? 'Verifying...' : 'Redeem Code'}
                  </button>
                </form>
              )}
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};
