import React from 'react';
import {
  Check,
  Cookie,
  ExternalLink,
  FileText,
  Gift,
  KeyRound,
  RefreshCw,
  Smartphone,
  Sparkles,
} from 'lucide-react';
import {useApp} from '../context/AppContext';
import {useAppUpdate} from '../hooks/usePWAInstall';
import {getCookieCheckoutUrl} from '../services/supportService';

interface SupportAndAppPanelProps {
  onOpenShop?: (initialTab?: 'buy' | 'redeem') => void;
  onOpenAuth?: () => void;
}

export const SupportAndAppPanel: React.FC<SupportAndAppPanelProps> = ({
  onOpenShop,
  onOpenAuth,
}) => {
  const {user, profile, notify} = useApp();
  const {
    appVersion,
    checkingUpdate,
    checkForAppUpdate,
    openWhatsNew,
  } = useAppUpdate();

  const isSupporter = Boolean(profile.isAdFree || profile.cookieSupporter);
  const isGuest = !user || user.isAnonymous;

  const handleCheckUpdate = async () => {
    const result = await checkForAppUpdate();
    if (result === 'opened_play_store') {
      notify('Checking Google Play Store for Mudai updates...', 'neutral');
    } else if (result === 'update_found') {
      notify('A new Mudai update is available on Google Play!', 'success');
    } else if (result === 'offline') {
      notify('You are offline. Reconnect to check Google Play for updates.', 'neutral');
    } else {
      notify(`Mudai v${appVersion} is up to date (updates via Google Play).`, 'success');
    }
  };

  return (
    <div className="space-y-5">
      {/* Support Mudai (Google Play Billing / Google Pay) */}
      <section className="liquid-glass rounded-3xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-base font-semibold text-[#F4F4F5] flex items-center gap-2">
              <Cookie className="h-4 w-4 text-amber-400 liquid-icon-glow-gold" />
              <span>Support Mudai</span>
            </h3>
            <p className="mt-0.5 text-xs text-[#A1A1AA]">
              Support development via Google Play / Google Pay, Ko-fi with code, or send a gift.
            </p>
          </div>
          {isSupporter && (
            <span className="inline-flex items-center gap-1.5 font-mono text-xs font-semibold">
              <Sparkles className="h-3.5 w-3.5 text-amber-300 liquid-icon-glow-gold" />
              <span className="liquid-text-shimmer-gold">Cookie Supporter</span>
            </span>
          )}
        </div>

        <div className="space-y-3">
          {/* Account Tier Card */}
          <div className="liquid-glass-subtle rounded-2xl p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <p className="text-sm font-semibold text-[#F4F4F5]">Reader Account</p>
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
                ? 'Thank you for supporting Mudai! Your Cookie Supporter badge is active across your synced devices.'
                : isGuest
                  ? 'You are reading in Guest mode. Sign in with Google or Email to sync your library, streak, and supporter status across devices.'
                  : 'Your library, reading streaks, and profile handle are synced with your Mudai account.'}
            </p>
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

          {/* Golden Cookie Card */}
          <div className="liquid-cookie-card rounded-2xl p-4 space-y-3">
            <div className="space-y-1">
              <p className="text-sm font-bold flex items-center gap-1.5">
                <Cookie className="h-4 w-4 text-amber-400 liquid-icon-glow-gold" />
                <span className="liquid-text-shimmer-gold">Golden Cookie Pass</span>
              </p>
              <p className="text-xs text-amber-100/80 leading-relaxed">
                One-time Ad-Free unlock via Google Play &amp; Google Pay, Ko-fi with code, or buy as a gift.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {isSupporter ? (
                <>
                  <button
                    type="button"
                    onClick={() => onOpenShop?.('buy')}
                    className="liquid-glass-subtle min-h-[42px] flex-1 rounded-xl border-amber-400/35 bg-amber-400/15 px-3.5 text-xs font-semibold hover:bg-amber-400/20 transition-colors inline-flex items-center justify-center gap-2"
                  >
                    <Check className="h-3.5 w-3.5 text-amber-300 liquid-icon-glow-gold" />
                    <span className="liquid-text-shimmer-gold">Cookie Supporter · Active</span>
                  </button>
                  <a
                    href={getCookieCheckoutUrl()}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="liquid-glass-subtle min-h-[42px] rounded-xl border-amber-400/30 px-3.5 text-xs font-semibold text-amber-100 hover:bg-amber-400/15 transition-colors inline-flex items-center justify-center gap-1.5 shrink-0"
                  >
                    <Gift className="h-3.5 w-3.5 text-amber-300" />
                    <span>Gift</span>
                    <ExternalLink className="h-3 w-3 opacity-80" />
                  </a>
                </>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={() => onOpenShop?.('buy')}
                    className="liquid-cookie-btn min-h-[42px] flex-1 rounded-xl px-3.5 text-xs font-bold transition-all active:scale-[0.98] inline-flex items-center justify-center gap-1.5"
                  >
                    <Cookie className="h-3.5 w-3.5" />
                    <span>Open Mudai Shop</span>
                  </button>
                  <a
                    href={getCookieCheckoutUrl()}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="liquid-glass-subtle min-h-[42px] rounded-xl border-amber-400/30 px-3 text-xs font-semibold text-amber-100 hover:bg-amber-400/15 transition-colors inline-flex items-center justify-center gap-1.5 shrink-0"
                  >
                    <Gift className="h-3.5 w-3.5 text-amber-300" />
                    <span>Gift</span>
                  </a>
                  <button
                    type="button"
                    onClick={() => onOpenShop?.('redeem')}
                    className="liquid-glass-subtle min-h-[42px] rounded-xl border-amber-400/30 px-3 text-xs font-semibold text-amber-100 hover:bg-amber-400/15 transition-colors inline-flex items-center justify-center gap-1.5 shrink-0"
                  >
                    <KeyRound className="h-3.5 w-3.5 text-amber-300" />
                    <span>Redeem</span>
                  </button>
                </>
              )}
            </div>
          </div>
        </div>
      </section>

      {/* Google Play Store Updates */}
      <section className="liquid-glass rounded-3xl p-5 space-y-3.5">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <Smartphone className="h-4 w-4 text-[#E4E4E7]" />
            <h3 className="text-base font-semibold text-[#F4F4F5]">Google Play Updates</h3>
            <span className="font-mono text-xs text-[#71717A] tabular-nums">v{appVersion}</span>
          </div>
          <p className="text-xs text-[#A1A1AA] leading-relaxed">
            Mudai updates are managed directly through Google Play Store so your library and offline
            chapters stay safe.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={checkingUpdate}
            onClick={() => void handleCheckUpdate()}
            className="liquid-glass-accent inline-flex min-h-[42px] flex-1 items-center justify-center gap-2 rounded-xl px-4 text-xs font-semibold text-white disabled:opacity-60 transition-colors whitespace-nowrap"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${checkingUpdate ? 'animate-spin' : ''}`} />
            <span>{checkingUpdate ? 'Checking Play Store...' : 'Check Google Play'}</span>
          </button>

          <button
            type="button"
            onClick={openWhatsNew}
            className="liquid-glass-subtle inline-flex min-h-[42px] items-center justify-center gap-2 rounded-xl px-3.5 text-xs font-medium text-[#D4D4D8] hover:text-white hover:bg-white/[0.08] transition-colors whitespace-nowrap"
          >
            <FileText className="h-3.5 w-3.5" />
            <span>What&apos;s New</span>
          </button>
        </div>
      </section>
    </div>
  );
};
