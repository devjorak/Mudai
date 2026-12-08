import React, {useEffect, useMemo, useState} from 'react';
import {AnimatePresence, motion} from 'motion/react';
import {
  AlertCircle,
  Check,
  Cookie,
  CreditCard,
  ExternalLink,
  Gift,
  KeyRound,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  X,
} from 'lucide-react';
import {useApp} from '../context/AppContext';
import {createMacAppMotion, MAC_BACKDROP_TRANSITION} from '../services/macMotion';
import {
  SHOP_PRODUCTS,
  getFormattedProductPrice,
  getPlayBillingState,
  isNativePlayBillingAvailable,
  launchNativePlayBilling,
  restoreNativePlayBilling,
  subscribePlayBilling,
  type PlayBillingState,
  type ShopProduct,
} from '../services/shopBillingService';
import {
  COOKIE_CURRENCIES,
  COOKIE_CURRENCY_LIST,
  detectDefaultCurrency,
  getCookieCheckoutUrl,
  normalizePromoCode,
  savePreferredCurrency,
  type CookieCurrencyCode,
} from '../services/supportService';

interface ShopModalProps {
  open: boolean;
  onClose: () => void;
  onRequestAuth?: () => void;
  initialTab?: 'buy' | 'redeem';
}

const SPRING_SEGMENT = {type: 'spring' as const, stiffness: 420, damping: 32, mass: 0.78};
const EASE_IOS = [0.22, 1, 0.36, 1] as const;

export const ShopModal: React.FC<ShopModalProps> = ({
  open,
  onClose,
  onRequestAuth,
  initialTab = 'buy',
}) => {
  const {user, profile, redeemCookieCode, setCookieSupporter} = useApp();

  const [activeTab, setActiveTab] = useState<'buy' | 'redeem'>(initialTab);
  const [currencyCode, setCurrencyCode] = useState<CookieCurrencyCode>(() =>
    detectDefaultCurrency(),
  );
  const [codeInput, setCodeInput] = useState('');
  const [redeeming, setRedeeming] = useState(false);
  const [playBusy, setPlayBusy] = useState(false);
  const [restoringPlay, setRestoringPlay] = useState(false);
  const [playState, setPlayState] = useState<PlayBillingState>(() => getPlayBillingState());
  const [feedback, setFeedback] = useState<{tone: 'success' | 'error' | 'neutral'; message: string} | null>(
    null,
  );

  const hasPlayBilling = playState.available || isNativePlayBillingAvailable();

  useEffect(() => {
    if (open) {
      setActiveTab(initialTab);
      setFeedback(null);
      setPlayBusy(false);
      setRestoringPlay(false);
      setPlayState(getPlayBillingState());
    }
  }, [open, initialTab]);

  useEffect(() => {
    return subscribePlayBilling((event) => {
      setPlayState({
        available: event.available,
        ready: event.ready,
        connected: event.connected,
        ownedAdFree: event.ownedAdFree,
        productId: event.productId,
        formattedPrice: event.formattedPrice,
        currencyCode: event.currencyCode,
        title: event.title,
      });

      if (event.type === 'sync') return;

      setPlayBusy(false);
      setRestoringPlay(false);

      if (event.type === 'purchased' || event.type === 'restored') {
        void setCookieSupporter(true);
        setFeedback({
          tone: 'success',
          message:
            event.message || 'Payment confirmed via Google Play! Golden Cookie Ad-Free is now active.',
        });
      } else if (event.type === 'pending') {
        setFeedback({
          tone: 'neutral',
          message:
            event.message ||
            'Your Google Play payment is pending. Ad-Free unlocks automatically once confirmed.',
        });
      } else if (event.type === 'cancelled') {
        setFeedback({
          tone: 'neutral',
          message: event.message || 'Google Play checkout cancelled.',
        });
      } else if (event.type === 'not_found') {
        setFeedback({
          tone: 'neutral',
          message: event.message || 'No previous Google Play purchase found on this account.',
        });
      } else if (event.type === 'error') {
        setFeedback({
          tone: 'error',
          message: event.message || 'Unable to complete Google Play checkout right now.',
        });
      }
    });
  }, [setCookieSupporter]);

  useEffect(() => {
    if (!playBusy) return;
    const timer = window.setTimeout(() => {
      setPlayBusy(false);
    }, 15000);
    return () => window.clearTimeout(timer);
  }, [playBusy]);

  useEffect(() => {
    if (!restoringPlay) return;
    const timer = window.setTimeout(() => {
      setRestoringPlay(false);
    }, 15000);
    return () => window.clearTimeout(timer);
  }, [restoringPlay]);

  const isAdFree = Boolean(profile.isAdFree || profile.cookieSupporter || playState.ownedAdFree);
  const isAnonymousGuest = Boolean(user?.isAnonymous);
  const cookieProduct: ShopProduct = SHOP_PRODUCTS[0];
  const currency = COOKIE_CURRENCIES[currencyCode];
  const priceLabel = getFormattedProductPrice(cookieProduct, currencyCode, playState);
  const displayCurrencyCode = playState.currencyCode || currency.code;
  const koFiCheckoutUrl = getCookieCheckoutUrl();

  const handleCurrencyChange = (next: CookieCurrencyCode) => {
    setCurrencyCode(next);
    savePreferredCurrency(next);
  };

  const handlePlayStoreBuy = () => {
    if (playBusy) return;
    setFeedback(null);
    if (!hasPlayBilling) {
      setFeedback({
        tone: 'neutral',
        message:
          'Google Play & Google Pay checkout opens directly inside the Mudai Android app installed from Google Play.',
      });
      return;
    }
    setPlayBusy(true);
    const launched = launchNativePlayBilling('vip_remove_ads');
    if (!launched) {
      setPlayBusy(false);
      setFeedback({
        tone: 'error',
        message: 'Could not launch Google Play Billing on this device.',
      });
    }
  };

  const handleRestorePlayPurchase = () => {
    if (restoringPlay || !hasPlayBilling) return;
    setFeedback(null);
    setRestoringPlay(true);
    const started = restoreNativePlayBilling();
    if (!started) {
      setRestoringPlay(false);
      setFeedback({
        tone: 'error',
        message: 'Google Play Billing restore is unavailable on this device.',
      });
    }
  };

  const handleRedeemSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (redeeming) return;
    setFeedback(null);
    setRedeeming(true);
    try {
      const result = await redeemCookieCode(codeInput);
      setFeedback({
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

  const macMotion = useMemo(() => createMacAppMotion(0.76), [open]);

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{opacity: 0}}
          animate={{opacity: 1}}
          exit={{opacity: 0}}
          transition={MAC_BACKDROP_TRANSITION}
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/82 p-4"
          onClick={onClose}
        >
          <motion.div
            {...macMotion}
            onClick={(e) => e.stopPropagation()}
            className="liquid-glass-modal w-full max-w-md rounded-[28px] p-6 space-y-5 max-h-[90vh] overflow-y-auto will-change-transform"
          >
            {/* Header */}
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="text-lg font-bold tracking-tight flex items-center gap-2">
                  <Cookie className="h-5 w-5 text-amber-400 liquid-icon-glow-gold" />
                  <span className="liquid-text-shimmer-gold">Mudai Shop</span>
                </h2>
                <p className="mt-0.5 text-xs text-[#A1A1AA]">
                  Unlock Ad-Free with Google Play / Google Pay, Ko-fi with a code, or send as a gift.
                </p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                {activeTab === 'buy' && !playState.formattedPrice && (
                  <label className="liquid-glass-subtle inline-flex min-h-[34px] items-center justify-center rounded-xl px-2.5 py-1 text-xs border-amber-400/25 cursor-pointer">
                    <span className="sr-only">Currency</span>
                    <select
                      aria-label="Cookie currency"
                      value={currencyCode}
                      onChange={(e) => handleCurrencyChange(e.target.value as CookieCurrencyCode)}
                      className="appearance-none bg-transparent text-center font-mono text-xs font-semibold text-amber-200 focus:outline-none cursor-pointer"
                    >
                      {COOKIE_CURRENCY_LIST.map((opt) => (
                        <option key={opt.code} value={opt.code} className="bg-[#0A0A0C] text-white">
                          {opt.code}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
                <motion.button
                  type="button"
                  whileTap={{scale: 0.92}}
                  onClick={onClose}
                  aria-label="Close shop modal"
                  className="flex min-h-[40px] min-w-[40px] -mr-2 items-center justify-center rounded-xl text-[#A1A1AA] hover:text-white transition-colors"
                >
                  <X className="h-5 w-5" />
                </motion.button>
              </div>
            </div>

            {/* Segmented Control: Buy | Redeem Code */}
            <div
              role="tablist"
              aria-label="Shop sections"
              className="liquid-glass-subtle grid grid-cols-2 gap-1 rounded-2xl p-1"
            >
              <motion.button
                type="button"
                role="tab"
                whileTap={{scale: 0.97}}
                aria-selected={activeTab === 'buy'}
                onClick={() => {
                  setActiveTab('buy');
                  setFeedback(null);
                }}
                className={`relative min-h-[40px] rounded-xl px-3 text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors ${
                  activeTab === 'buy' ? 'text-[#FEF3C7]' : 'text-[#A1A1AA] hover:text-white'
                }`}
              >
                {activeTab === 'buy' && (
                  <motion.span
                    layoutId="shop-segment-pill"
                    transition={SPRING_SEGMENT}
                    className="liquid-segment-lens rounded-xl"
                  />
                )}
                <Cookie className="relative z-10 h-3.5 w-3.5 text-amber-300" />
                <span className="relative z-10">Golden Cookie</span>
              </motion.button>
              <motion.button
                type="button"
                role="tab"
                whileTap={{scale: 0.97}}
                aria-selected={activeTab === 'redeem'}
                onClick={() => {
                  setActiveTab('redeem');
                  setFeedback(null);
                }}
                className={`relative min-h-[40px] rounded-xl px-3 text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors ${
                  activeTab === 'redeem' ? 'text-[#FEF3C7]' : 'text-[#A1A1AA] hover:text-white'
                }`}
              >
                {activeTab === 'redeem' && (
                  <motion.span
                    layoutId="shop-segment-pill"
                    transition={SPRING_SEGMENT}
                    className="liquid-segment-lens rounded-xl"
                  />
                )}
                <KeyRound className="relative z-10 h-3.5 w-3.5 text-amber-300" />
                <span className="relative z-10">Redeem Code</span>
              </motion.button>
            </div>

            <AnimatePresence mode="wait" initial={false}>
              {activeTab === 'buy' ? (
                <motion.section
                  key="shop-tab-buy"
                  initial={{opacity: 0, y: 8, scale: 0.985}}
                  animate={{opacity: 1, y: 0, scale: 1}}
                  exit={{opacity: 0, y: -6, scale: 0.985}}
                  transition={{duration: 0.2, ease: EASE_IOS}}
                  className="liquid-cookie-card rounded-2xl p-5 space-y-4"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-center gap-2.5">
                      <span className="inline-flex h-9 w-9 items-center justify-center rounded-xl bg-amber-400/20 border border-amber-300/35 text-amber-300 shadow-[0_0_16px_rgba(245,158,11,0.32)]">
                        <Cookie className="h-4 w-4" />
                      </span>
                      <div>
                        <p className="text-sm font-bold liquid-text-shimmer-gold">Golden Cookie Pass</p>
                        <p className="text-[11px] text-amber-200/75">
                          {playState.formattedPrice
                            ? 'Google Play · Instant unlock'
                            : `${currency.region} · One-time unlock`}
                        </p>
                      </div>
                    </div>

                    {isAdFree && (
                      <span className="inline-flex items-center gap-1 font-mono text-[11px] font-semibold">
                        <Check className="h-3.5 w-3.5 text-amber-300 liquid-icon-glow-gold" />
                        <span className="liquid-text-shimmer-gold">Active</span>
                      </span>
                    )}
                  </div>

                  <div className="flex items-baseline gap-2">
                    <span className="font-mono text-3xl font-bold tabular-nums liquid-text-shimmer-gold">
                      {priceLabel}
                    </span>
                    <span className="font-mono text-xs text-amber-200/70">
                      {displayCurrencyCode} · one-time purchase
                    </span>
                  </div>

                  <div className="space-y-2 text-xs text-amber-100/85">
                    <p className="flex items-start gap-2">
                      <Cookie className="h-3.5 w-3.5 mt-0.5 text-amber-300 shrink-0" />
                      <span>Permanently removes all ads across Mudai on your synced account.</span>
                    </p>
                    <p className="flex items-start gap-2">
                      <Sparkles className="h-3.5 w-3.5 mt-0.5 text-amber-300 shrink-0" />
                      <span>Unlocks the Golden Cookie Supporter badge on your profile.</span>
                    </p>
                    <p className="flex items-start gap-2">
                      <CreditCard className="h-3.5 w-3.5 mt-0.5 text-amber-300 shrink-0" />
                      <span>
                        Instant unlock via Google Play / Google Pay, or get a redeemable code on Ko-fi for yourself or as a gift.
                      </span>
                    </p>
                  </div>

                  {/* Supported Google Play in-app payment methods */}
                  <div className="rounded-xl border border-amber-300/15 bg-black/25 px-3 py-2.5 space-y-1.5">
                    <p className="text-[10px] font-semibold uppercase tracking-wider text-amber-200/70">
                      Google Play Checkout Supports
                    </p>
                    <div className="flex flex-wrap gap-1.5 text-[11px] font-medium text-[#E4E4E7]">
                      {['Google Pay', 'Debit / Credit Cards', 'E-Wallets', 'Play Balance', 'Carrier Billing'].map(
                        (method) => (
                          <span
                            key={method}
                            className="rounded-lg border border-white/10 bg-white/[0.05] px-2 py-0.5 text-[10.5px] text-amber-100/90"
                          >
                            {method}
                          </span>
                        ),
                      )}
                    </div>
                  </div>

                  {feedback && (
                    <div
                      role="status"
                      className={`rounded-xl px-3.5 py-2.5 text-xs flex items-start gap-2 ${
                        feedback.tone === 'success'
                          ? 'bg-emerald-500/15 border border-emerald-400/30 text-emerald-200'
                          : feedback.tone === 'error'
                            ? 'bg-rose-500/15 border border-rose-400/30 text-rose-200'
                            : 'bg-white/[0.06] border border-white/15 text-[#E4E4E7]'
                      }`}
                    >
                      {feedback.tone === 'success' ? (
                        <Check className="h-4 w-4 shrink-0 mt-0.5" />
                      ) : (
                        <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                      )}
                      <span>{feedback.message}</span>
                    </div>
                  )}

                  {isAdFree ? (
                    <div className="space-y-2.5 pt-1">
                      <div className="liquid-glass-subtle rounded-xl border-amber-400/35 px-3.5 py-2.5 flex items-center gap-2 text-xs font-semibold text-amber-200">
                        <Check className="h-4 w-4 shrink-0 text-amber-300" />
                        <span>Golden Cookie Ad-Free is active on your account.</span>
                      </div>
                      <a
                        href={koFiCheckoutUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="liquid-glass-subtle min-h-[44px] w-full rounded-xl px-4 text-xs font-semibold text-[#FEF3C7] hover:bg-amber-400/15 transition-colors inline-flex items-center justify-center gap-2"
                      >
                        <Gift className="h-4 w-4 text-amber-300" />
                        <span>Buy as a Gift (Ko-fi)</span>
                        <ExternalLink className="h-3.5 w-3.5 text-amber-200/80" />
                      </a>
                    </div>
                  ) : (
                    <div className="space-y-2 pt-1">
                      {/* Primary Google Play / Google Pay Checkout */}
                      <motion.button
                        type="button"
                        whileTap={{scale: 0.98}}
                        disabled={playBusy}
                        onClick={handlePlayStoreBuy}
                        className="liquid-cookie-btn min-h-[46px] w-full rounded-xl px-4 text-xs font-bold inline-flex items-center justify-center gap-2 disabled:opacity-60 transition-all"
                      >
                        <CreditCard className="h-4 w-4" />
                        <span>
                          {playBusy
                            ? 'Opening Google Play...'
                            : `Buy with Google Play / GPay · ${priceLabel}`}
                        </span>
                      </motion.button>

                      {/* Restore Google Play Purchase (on Android) */}
                      {hasPlayBilling && (
                        <motion.button
                          type="button"
                          whileTap={{scale: 0.98}}
                          disabled={restoringPlay}
                          onClick={handleRestorePlayPurchase}
                          className="liquid-glass-subtle min-h-[40px] w-full rounded-xl px-4 text-xs font-semibold text-amber-100 hover:bg-white/[0.08] disabled:opacity-60 transition-colors inline-flex items-center justify-center gap-1.5"
                        >
                          <RefreshCw className={`h-3.5 w-3.5 text-amber-300 ${restoringPlay ? 'animate-spin' : ''}`} />
                          <span>{restoringPlay ? 'Checking Google Play...' : 'Restore Play Store Purchase'}</span>
                        </motion.button>
                      )}

                      {/* Ko-fi with Code + Buy as a Gift (both direct to Ko-fi) */}
                      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                        <a
                          href={koFiCheckoutUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="liquid-glass-subtle min-h-[44px] w-full rounded-xl px-3.5 text-xs font-semibold text-amber-100 hover:bg-white/[0.08] transition-colors inline-flex items-center justify-center gap-1.5 text-center"
                        >
                          <Cookie className="h-3.5 w-3.5 shrink-0 text-amber-300" />
                          <span>Ko-fi (With Code)</span>
                          <ExternalLink className="h-3 w-3 shrink-0 text-amber-200/80" />
                        </a>

                        <a
                          href={koFiCheckoutUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="liquid-glass-subtle min-h-[44px] w-full rounded-xl border-amber-400/25 px-3.5 text-xs font-semibold text-[#FEF3C7] hover:bg-amber-400/15 transition-colors inline-flex items-center justify-center gap-1.5 text-center"
                        >
                          <Gift className="h-3.5 w-3.5 shrink-0 text-amber-300" />
                          <span>Buy as a Gift</span>
                          <ExternalLink className="h-3 w-3 shrink-0 text-amber-200/80" />
                        </a>
                      </div>

                      <motion.button
                        type="button"
                        whileTap={{scale: 0.98}}
                        onClick={() => setActiveTab('redeem')}
                        className="liquid-glass-subtle min-h-[40px] w-full rounded-xl px-4 text-xs font-medium text-[#D4D4D8] hover:text-white hover:bg-white/[0.08] transition-colors inline-flex items-center justify-center gap-1.5"
                      >
                        <KeyRound className="h-3.5 w-3.5 text-amber-300" />
                        <span>Have a Ko-fi or Gift code? Redeem here</span>
                      </motion.button>
                    </div>
                  )}
                </motion.section>
              ) : (
                /* Redeem Code Tab */
                <motion.section
                  key="shop-tab-redeem"
                  initial={{opacity: 0, y: 8, scale: 0.985}}
                  animate={{opacity: 1, y: 0, scale: 1}}
                  exit={{opacity: 0, y: -6, scale: 0.985}}
                  transition={{duration: 0.2, ease: EASE_IOS}}
                  className="liquid-glass-subtle rounded-2xl p-5 space-y-4 border-amber-400/20"
                >
                  <div className="space-y-1">
                    <h3 className="text-sm font-bold flex items-center gap-2">
                      <KeyRound className="h-4 w-4 text-amber-300 liquid-icon-glow-gold" />
                      <span className="liquid-text-shimmer-gold">Redeem Golden Cookie Code</span>
                    </h3>
                    <p className="text-xs text-[#A1A1AA] leading-relaxed">
                      Enter your single-use{' '}
                      <span className="font-mono text-[#E4E4E7]">MUDAI-…</span> activation code
                      below to activate Ad-Free on your account.
                    </p>
                  </div>

                  {isAdFree ? (
                    <div className="liquid-cookie-card rounded-2xl p-4 space-y-2">
                      <div className="flex items-center gap-2 text-sm font-bold">
                        <Cookie className="h-4 w-4 text-amber-300 liquid-icon-glow-gold" />
                        <span className="liquid-text-shimmer-gold">Golden Cookie Active</span>
                      </div>
                      <p className="text-xs text-amber-100/80 leading-relaxed">
                        Thank you for supporting Mudai! Your Golden Cookie pass is linked to your
                        account and synced across your devices.
                      </p>
                    </div>
                  ) : !user ? (
                    <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-4 space-y-3">
                      <p className="text-xs text-[#D4D4D8] leading-relaxed">
                        Sign in first so your Golden Cookie is permanently saved to your Mudai
                        account across all devices.
                      </p>
                      {onRequestAuth && (
                        <motion.button
                          type="button"
                          whileTap={{scale: 0.97}}
                          onClick={() => {
                            onClose();
                            onRequestAuth();
                          }}
                          className="liquid-cookie-btn min-h-[42px] w-full rounded-xl px-4 text-xs font-bold inline-flex items-center justify-center gap-2"
                        >
                          <span>Sign In to Redeem Code</span>
                        </motion.button>
                      )}
                    </div>
                  ) : (
                    <form onSubmit={handleRedeemSubmit} className="space-y-3">
                      {isAnonymousGuest && (
                        <div className="rounded-xl border border-amber-400/25 bg-amber-400/10 px-3 py-2 text-[11px] text-amber-100/90 leading-relaxed">
                          You are signed in as a Guest. Sign in with Google or Email first if you
                          want your Cookie status backed up across devices.
                        </div>
                      )}

                      <div className="space-y-1.5">
                        <label
                          htmlFor="mudai-promo-code-input"
                          className="block text-[11px] font-medium text-[#A1A1AA]"
                        >
                          Activation Code
                        </label>
                        <input
                          id="mudai-promo-code-input"
                          type="text"
                          value={codeInput}
                          onChange={(e) => {
                            setCodeInput(normalizePromoCode(e.target.value));
                            if (feedback) setFeedback(null);
                          }}
                          placeholder="MUDAI-XXXXXXXXXX"
                          autoComplete="off"
                          autoCapitalize="characters"
                          spellCheck={false}
                          maxLength={32}
                          className="w-full min-h-[46px] rounded-xl border border-white/15 bg-black/50 px-3.5 font-mono text-sm font-semibold tracking-wider text-[#FEF3C7] placeholder:text-[#52525B] focus:border-amber-400/60 focus:outline-none"
                        />
                      </div>

                      {feedback && (
                        <div
                          role="status"
                          className={`rounded-xl px-3.5 py-2.5 text-xs flex items-start gap-2 ${
                            feedback.tone === 'success'
                              ? 'bg-emerald-500/15 border border-emerald-400/30 text-emerald-200'
                              : 'bg-rose-500/15 border border-rose-400/30 text-rose-200'
                          }`}
                        >
                          {feedback.tone === 'success' ? (
                            <Check className="h-4 w-4 shrink-0 mt-0.5" />
                          ) : (
                            <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                          )}
                          <span>{feedback.message}</span>
                        </div>
                      )}

                      <motion.button
                        type="submit"
                        whileTap={{scale: 0.98}}
                        disabled={redeeming || !codeInput.trim()}
                        className="liquid-cookie-btn min-h-[44px] w-full rounded-xl px-4 text-xs font-bold inline-flex items-center justify-center gap-2 disabled:opacity-50 transition-all"
                      >
                        <Cookie className="h-4 w-4" />
                        <span>{redeeming ? 'Verifying Code...' : 'Redeem Cookie Code'}</span>
                      </motion.button>
                      <a
                        href={koFiCheckoutUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="flex min-h-[38px] items-center justify-center gap-1.5 rounded-xl border border-white/10 bg-white/[0.03] px-3 text-[11px] font-medium text-amber-200/85 hover:bg-amber-400/10 hover:text-amber-100 transition-colors"
                      >
                        <Gift className="h-3.5 w-3.5 text-amber-300" />
                        <span>Get a code or buy as a gift on Ko-fi</span>
                        <ExternalLink className="h-3 w-3 opacity-80" />
                      </a>
                    </form>
                  )}
                </motion.section>
              )}
            </AnimatePresence>

            {/* Footer Status */}
            <div className="flex items-center justify-between gap-2 text-[11px] text-[#71717A]">
              <span className="inline-flex items-center gap-1.5">
                <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-amber-300/70" />
                <span>Google Play / GPay · Ko-fi Code &amp; Gift</span>
              </span>
              {!user && onRequestAuth && (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onRequestAuth();
                  }}
                  className="font-semibold text-amber-300 hover:text-amber-200 transition-colors"
                >
                  Sign in to sync
                </button>
              )}
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
