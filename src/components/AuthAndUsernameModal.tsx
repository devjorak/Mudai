import React, {useEffect, useMemo, useState} from 'react';
import {AnimatePresence, motion} from 'motion/react';
import mudaiLogoImg from '../assets/images/mudai_logo_1795991004306.jpg';
import {
  ArrowRight,
  AtSign,
  Check,
  Clock,
  Copy,
  Eye,
  EyeOff,
  KeyRound,
  Mail,
  ShieldCheck,
  UserCheck,
  X,
} from 'lucide-react';
import {LiquidSegmentedControl} from './LiquidControls';
import {useApp} from '../context/AppContext';
import {getAndroidNativePackageInfo} from '../lib/firebase';
import {createMacAppMotion, MAC_BACKDROP_TRANSITION} from '../services/macMotion';
import {
  USERNAME_MAX_LENGTH,
  USERNAME_MIN_LENGTH,
  getUsernameCooldownInfo,
  normalizeUsername,
  validateUsername,
} from '../services/supportService';

interface AuthAndUsernameModalProps {
  open: boolean;
  forceUsernameMode?: boolean;
  isStartupWelcome?: boolean;
  onClose: () => void;
}

const GoogleGlyph: React.FC<{className?: string}> = ({className = 'h-4 w-4'}) => (
  <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
    <path
      fill="currentColor"
      d="M21.805 10.023h-9.72v3.954h5.595c-.242 1.277-.972 2.36-2.07 3.084v2.562h3.344c1.957-1.802 3.084-4.456 3.084-7.612 0-.67-.062-1.324-.233-1.988z"
    />
    <path
      fill="currentColor"
      opacity="0.85"
      d="M12.085 22c2.795 0 5.14-.926 6.854-2.512l-3.344-2.562c-.927.622-2.113.992-3.51.992-2.702 0-4.99-1.825-5.808-4.28H2.825v2.642C4.53 19.662 8.03 22 12.085 22z"
    />
    <path
      fill="currentColor"
      opacity="0.7"
      d="M6.277 13.638a5.98 5.98 0 0 1 0-3.82V7.176H2.825a10.014 10.014 0 0 0 0 9.104l3.452-2.642z"
    />
    <path
      fill="currentColor"
      opacity="0.95"
      d="M12.085 5.995c1.522 0 2.887.523 3.963 1.55l2.97-2.97C17.22 2.9 14.88 2 12.085 2 8.03 2 4.53 4.338 2.825 7.176l3.452 2.642c.818-2.455 3.106-3.823 5.808-3.823z"
    />
  </svg>
);

export const AuthAndUsernameModal: React.FC<AuthAndUsernameModalProps> = ({
  open,
  forceUsernameMode = false,
  isStartupWelcome = false,
  onClose,
}) => {
  const {
    user,
    userProfileLoaded,
    profile,
    authProviderNotice,
    unauthorizedDomain,
    androidGoogleSetup,
    dismissAuthProviderNotice,
    dismissUnauthorizedDomain,
    dismissAndroidGoogleSetup,
    signInWithEmail,
    signUpWithEmail,
    sendPasswordReset,
    signInAsGuest,
    signInWithGoogle,
    checkUsernameAvailability,
    completeProfileOnboarding,
  } = useApp();

  const [authTab, setAuthTab] = useState<'signin' | 'signup'>('signin');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [authBusy, setAuthBusy] = useState(false);
  const [resetBusy, setResetBusy] = useState(false);
  const [authError, setAuthError] = useState('');
  const [authSuccess, setAuthSuccess] = useState('');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  // Onboarding / Profile Setup fields (Display Name + Unique @username)
  const [onboardingDisplayName, setOnboardingDisplayName] = useState('');
  const [handleInput, setHandleInput] = useState('');
  const [handleStatus, setHandleStatus] = useState<
    'idle' | 'checking' | 'available' | 'taken' | 'current' | 'invalid'
  >('idle');
  const [handleReason, setHandleReason] = useState('');
  const [claiming, setClaiming] = useState(false);

  const isOnboardingStep = Boolean(user) && (forceUsernameMode || !profile.username);
  const cooldown = getUsernameCooldownInfo(
    profile.lastUsernameChange,
    Boolean(profile.username),
  );

  // If the user just signed in (e.g., via Google or Apple) and ALREADY has a username, close automatically!
  useEffect(() => {
    if (!open || forceUsernameMode) return;
    if (user && userProfileLoaded && profile.username) {
      onClose();
    }
  }, [open, forceUsernameMode, user, userProfileLoaded, profile.username, onClose]);

  useEffect(() => {
    if (!open) return;
    setAuthError('');
    setAuthSuccess('');
    setShowPassword(false);
    setHandleReason('');
    const suggestedName =
      profile.displayName && profile.displayName !== 'Reader'
        ? profile.displayName
        : user?.displayName || '';
    setOnboardingDisplayName(suggestedName);
    if (profile.username) {
      setHandleInput(profile.username);
    } else {
      setHandleInput('');
    }
  }, [open, profile.username, profile.displayName, user?.displayName]);

  // Live debounced uniqueness & profanity check for 3-15 char @username
  useEffect(() => {
    if (!open || !isOnboardingStep) return;
    const raw = handleInput.trim();
    if (!raw) {
      setHandleStatus('idle');
      setHandleReason('');
      return;
    }
    const validation = validateUsername(raw);
    if (!validation.ok) {
      setHandleStatus('invalid');
      setHandleReason(validation.reason || 'Invalid username.');
      return;
    }
    if (validation.normalized === normalizeUsername(profile.username || '')) {
      setHandleStatus('current');
      setHandleReason('');
      return;
    }

    setHandleStatus('checking');
    setHandleReason('');
    let cancelled = false;
    const timer = window.setTimeout(() => {
      void checkUsernameAvailability(validation.normalized).then((res) => {
        if (cancelled) return;
        setHandleStatus(res);
        if (res === 'taken') {
          setHandleReason(`@${validation.normalized} is already taken.`);
        }
      });
    }, 300);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [handleInput, open, isOnboardingStep, profile.username, checkUsernameAvailability]);

  const handleEmailSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError('');
    setAuthSuccess('');
    const trimmedEmail = email.trim();
    if (!trimmedEmail || !trimmedEmail.includes('@')) {
      setAuthError('Please enter a valid email address.');
      return;
    }
    if (!password) {
      setAuthError('Please enter your password.');
      return;
    }
    setAuthBusy(true);
    try {
      const res =
        authTab === 'signin'
          ? await signInWithEmail(trimmedEmail, password)
          : await signUpWithEmail(trimmedEmail, password);
      if (!res.ok) {
        setAuthError(res.message);
      } else {
        setPassword('');
      }
    } finally {
      setAuthBusy(false);
    }
  };

  const handleForgotPassword = async () => {
    setAuthError('');
    setAuthSuccess('');
    const trimmedEmail = email.trim();
    if (!trimmedEmail || !trimmedEmail.includes('@')) {
      setAuthError('Enter your email address above first so we can send a reset link.');
      return;
    }
    setResetBusy(true);
    try {
      const res = await sendPasswordReset(trimmedEmail);
      if (res.ok) {
        setAuthSuccess(res.message);
      } else {
        setAuthError(res.message);
      }
    } finally {
      setResetBusy(false);
    }
  };

  const handleGuestLogin = async () => {
    setAuthError('');
    setAuthBusy(true);
    try {
      const res = await signInAsGuest();
      if (!res.ok) {
        setAuthError(res.message);
      } else if (res.localOnly) {
        onClose();
      }
    } finally {
      setAuthBusy(false);
    }
  };

  const handleGoogleClick = async () => {
    setAuthError('');
    setAuthBusy(true);
    try {
      const res = await signInWithGoogle();
      if (!res.ok) {
        setAuthError(res.message);
      }
    } finally {
      setAuthBusy(false);
    }
  };

  const copyValue = (key: string, value: string) => {
    if (!value || typeof navigator === 'undefined' || !navigator.clipboard) return;
    void navigator.clipboard.writeText(value).then(() => {
      setCopiedKey(key);
      window.setTimeout(() => {
        setCopiedKey((prev) => (prev === key ? null : prev));
      }, 1800);
    });
  };

  const handleOnboardingSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setHandleReason('');
    const finalName = onboardingDisplayName.trim();
    if (!finalName) {
      setHandleReason('Please enter a display name.');
      return;
    }
    setClaiming(true);
    try {
      const res = await completeProfileOnboarding(finalName, handleInput);
      if (!res.ok) {
        setHandleReason(res.message);
        return;
      }
      onClose();
    } finally {
      setClaiming(false);
    }
  };

  const macMotion = useMemo(() => createMacAppMotion(0.78), [open]);

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{opacity: 0}}
          animate={{opacity: 1}}
          exit={{opacity: 0}}
          transition={MAC_BACKDROP_TRANSITION}
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/84 p-4"
          onClick={() => {
            if (!isOnboardingStep || profile.username) onClose();
          }}
        >
          <motion.div
            {...macMotion}
            onClick={(e) => e.stopPropagation()}
            className="liquid-glass-modal w-full max-w-md rounded-3xl p-6 space-y-5 max-h-[92vh] overflow-y-auto will-change-transform"
          >
            {/* Brand + Header */}
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-start gap-3">
                {!isOnboardingStep && (
                  <div className="h-11 w-11 shrink-0 overflow-hidden rounded-2xl bg-[#F7F6F2] ring-1 ring-white/25 shadow-[0_10px_24px_rgba(0,0,0,0.6)]">
                    <img
                      src={mudaiLogoImg}
                      alt="Mudai"
                      className="h-full w-full object-cover"
                    />
                  </div>
                )}
                <div>
                  <h2 className="text-lg font-bold tracking-tight text-[#F4F4F5] flex items-center gap-2">
                    {isOnboardingStep ? (
                      <>
                        <AtSign className="h-5 w-5 text-[#E4E4E7]" />
                        <span>
                          {profile.username ? 'Update Profile & @username' : 'Set Up Your Profile'}
                        </span>
                      </>
                    ) : isStartupWelcome ? (
                      <span>Welcome to Mudai</span>
                    ) : (
                      <span>Sign in to Mudai</span>
                    )}
                  </h2>
                  <p className="mt-1 text-[13px] text-[#A1A1AA] leading-relaxed">
                    {isOnboardingStep
                      ? 'Choose your display name and unique @username to continue into Mudai.'
                      : 'Sync your library, reading progress, and stats across devices.'}
                  </p>
                </div>
              </div>
              {(!isOnboardingStep || profile.username) && (
                <button
                  type="button"
                  onClick={onClose}
                  aria-label="Close modal"
                  className="flex min-h-[40px] min-w-[40px] -mr-2 -mt-1 items-center justify-center rounded-xl text-[#A1A1AA] hover:text-white"
                >
                  <X className="h-5 w-5" />
                </button>
              )}
            </div>

            {isOnboardingStep ? (
              <form onSubmit={(e) => void handleOnboardingSubmit(e)} className="space-y-4">
                {/* Step 1: Display Name */}
                <div className="space-y-1.5">
                  <label
                    htmlFor="mudai-onboarding-name"
                    className="block text-xs font-medium text-[#D4D4D8]"
                  >
                    Display Name
                  </label>
                  <input
                    id="mudai-onboarding-name"
                    type="text"
                    required
                    maxLength={80}
                    value={onboardingDisplayName}
                    onChange={(e) => setOnboardingDisplayName(e.target.value)}
                    placeholder="How readers see your name"
                    className="liquid-glass-subtle min-h-[46px] w-full rounded-xl px-3.5 text-sm text-[#F4F4F5] placeholder-[#71717A] focus:border-white/30 focus:outline-none"
                  />
                </div>

                {/* Step 2: Unique @username */}
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <label
                      htmlFor="mudai-claim-username"
                      className="text-xs font-medium text-[#D4D4D8]"
                    >
                      Unique Username ({USERNAME_MIN_LENGTH}–{USERNAME_MAX_LENGTH} chars)
                    </label>
                    {handleStatus === 'checking' && (
                      <span className="font-mono text-[11px] text-[#A1A1AA]">Checking...</span>
                    )}
                    {handleStatus === 'available' && (
                      <span className="inline-flex items-center gap-1 font-mono text-[11px] text-white">
                        <Check className="h-3 w-3" /> Available
                      </span>
                    )}
                    {handleStatus === 'taken' && (
                      <span className="font-mono text-[11px] text-[#A1A1AA]">Already taken</span>
                    )}
                    {handleStatus === 'invalid' && (
                      <span className="font-mono text-[11px] text-[#A1A1AA]">Not allowed</span>
                    )}
                  </div>

                  <div className="relative">
                    <span className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 font-mono text-sm text-[#71717A]">
                      @
                    </span>
                    <input
                      id="mudai-claim-username"
                      type="text"
                      autoFocus
                      maxLength={USERNAME_MAX_LENGTH}
                      value={handleInput}
                      disabled={!cooldown.canChange}
                      onChange={(e) =>
                        setHandleInput(
                          e.target.value
                            .toLowerCase()
                            .replace(/[^a-z0-9_]/g, '')
                            .slice(0, USERNAME_MAX_LENGTH),
                        )
                      }
                      placeholder="midnight_reader"
                      className="liquid-glass-subtle min-h-[46px] w-full rounded-xl pl-8 pr-12 font-mono text-sm text-[#F4F4F5] placeholder-[#71717A] focus:border-white/30 focus:outline-none disabled:opacity-50"
                    />
                    <span className="pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2 font-mono text-[11px] text-[#71717A] tabular-nums">
                      {handleInput.length}/{USERNAME_MAX_LENGTH}
                    </span>
                  </div>

                  {handleReason && <p className="text-xs text-[#E4E4E7]">{handleReason}</p>}

                  {!cooldown.canChange && (
                    <div className="liquid-glass-subtle flex items-center gap-2 rounded-xl px-3.5 py-2.5 text-xs text-[#D4D4D8]">
                      <Clock className="h-4 w-4 shrink-0 text-[#A1A1AA]" />
                      <span>
                        Username can only be changed once every 7 days ({cooldown.label}).
                      </span>
                    </div>
                  )}
                </div>

                <div className="liquid-glass-subtle rounded-2xl p-3.5 space-y-1 text-[11px] text-[#A1A1AA]">
                  <p className="flex items-center gap-1.5 text-[#D4D4D8] font-medium">
                    <ShieldCheck className="h-3.5 w-3.5" />
                    <span>Reader Handle Rules</span>
                  </p>
                  <p>• 3–15 characters · letters, numbers, and underscores only.</p>
                  <p>• Friends can add you directly using your @username.</p>
                  <p>• Handle changes are limited to once every 7 days.</p>
                </div>

                <div className="flex items-center gap-2 pt-1">
                  <button
                    type="submit"
                    disabled={
                      claiming ||
                      !cooldown.canChange ||
                      !onboardingDisplayName.trim() ||
                      handleStatus === 'taken' ||
                      handleStatus === 'invalid' ||
                      handleStatus === 'checking' ||
                      handleInput.length < USERNAME_MIN_LENGTH
                    }
                    className="liquid-glass-accent min-h-[46px] flex-1 rounded-xl px-4 text-xs font-semibold text-white disabled:opacity-45 transition-all inline-flex items-center justify-center gap-2"
                  >
                    <span>
                      {claiming
                        ? 'Saving profile...'
                        : profile.username
                          ? `Save @${handleInput || '...'}`
                          : 'Continue to Mudai'}
                    </span>
                    <ArrowRight className="h-4 w-4" />
                  </button>
                </div>
              </form>
            ) : (
              <div className="space-y-4">
                {/* Signed-In Tier Benefit Callout */}
                <div className="liquid-glass-subtle rounded-2xl px-3.5 py-2.5 flex items-center justify-between gap-3 border-white/15">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <ShieldCheck className="h-4 w-4 shrink-0 text-white" />
                    <p className="text-[11px] text-[#E4E4E7] leading-snug">
                      <span className="font-semibold text-white">Signed-in perks:</span> only{' '}
                      <span className="font-mono font-semibold text-white">3 ads/day</span> &amp;
                      cloud sync
                    </p>
                  </div>
                  <span className="font-mono text-[10px] font-semibold text-[#D4D4D8] shrink-0 tabular-nums">
                    3/day
                  </span>
                </div>

                {/* Sign In / Sign Up Mode Switcher */}
                <LiquidSegmentedControl<'signin' | 'signup'>
                  variant="grid"
                  gridClassName="grid-cols-2"
                  layoutId="auth-modal-mode-lens"
                  ariaLabel="Authentication mode"
                  value={authTab}
                  onChange={(next) => {
                    setAuthTab(next);
                    setAuthError('');
                    setAuthSuccess('');
                  }}
                  options={[
                    {value: 'signin', label: 'Sign In'},
                    {value: 'signup', label: 'Create Account'},
                  ]}
                />

                {/* Primary Google Sign-In Button (full-width thumb-friendly target) */}
                <button
                  type="button"
                  disabled={authBusy}
                  onClick={() => void handleGoogleClick()}
                  className="min-h-[52px] w-full rounded-2xl bg-[#F4F4F5] px-4 text-sm font-semibold text-[#09090B] hover:bg-white active:scale-[0.99] disabled:opacity-50 inline-flex items-center justify-center gap-2.5 transition-all shadow-[0_10px_28px_rgba(0,0,0,0.45)]"
                >
                  <GoogleGlyph className="h-[18px] w-[18px]" />
                  <span>Continue with Google</span>
                </button>

                {/* Divider */}
                <div className="flex items-center gap-3">
                  <div className="h-px flex-1 bg-white/10" />
                  <span className="font-mono text-[10px] uppercase tracking-wider text-[#71717A]">
                    or with email
                  </span>
                  <div className="h-px flex-1 bg-white/10" />
                </div>

                {/* Email / Password Form */}
                <form onSubmit={(e) => void handleEmailSubmit(e)} className="space-y-3">
                  <div>
                    <label className="block text-xs font-medium text-[#A1A1AA] mb-1">
                      Email Address
                    </label>
                    <div className="relative">
                      <Mail className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-[#71717A]" />
                      <input
                        type="email"
                        required
                        autoComplete="email"
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        placeholder="you@example.com"
                        className="liquid-glass-subtle min-h-[44px] w-full rounded-xl pl-10 pr-3.5 text-sm text-[#F4F4F5] placeholder-[#71717A] focus:border-white/30 focus:outline-none"
                      />
                    </div>
                  </div>

                  <div>
                    <div className="mb-1 flex items-center justify-between gap-2">
                      <label className="block text-xs font-medium text-[#A1A1AA]">
                        Password
                      </label>
                      {authTab === 'signin' && (
                        <button
                          type="button"
                          disabled={resetBusy || authBusy}
                          onClick={() => void handleForgotPassword()}
                          className="text-[11px] font-medium text-[#A1A1AA] hover:text-white transition-colors disabled:opacity-50"
                        >
                          {resetBusy ? 'Sending reset...' : 'Forgot password?'}
                        </button>
                      )}
                    </div>
                    <div className="relative">
                      <KeyRound className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-[#71717A]" />
                      <input
                        type={showPassword ? 'text' : 'password'}
                        required
                        minLength={6}
                        autoComplete={authTab === 'signin' ? 'current-password' : 'new-password'}
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        placeholder="At least 6 characters"
                        className="liquid-glass-subtle min-h-[44px] w-full rounded-xl pl-10 pr-11 text-sm text-[#F4F4F5] placeholder-[#71717A] focus:border-white/30 focus:outline-none"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword((prev) => !prev)}
                        aria-label={showPassword ? 'Hide password' : 'Show password'}
                        className="absolute right-2 top-1/2 -translate-y-1/2 flex h-8 w-8 items-center justify-center rounded-lg text-[#A1A1AA] hover:text-white transition-colors"
                      >
                        {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                      </button>
                    </div>
                  </div>

                  {authError && (
                    <div className="liquid-glass-subtle rounded-xl border-white/22 px-3.5 py-2.5 text-xs text-[#F4F4F5]">
                      {authError}
                    </div>
                  )}

                  {authSuccess && (
                    <div className="liquid-glass-subtle rounded-xl border-white/28 bg-white/[0.08] px-3.5 py-2.5 text-xs text-white flex items-start gap-2">
                      <Check className="h-4 w-4 shrink-0 mt-0.5 text-white" />
                      <span>{authSuccess}</span>
                    </div>
                  )}

                  <button
                    type="submit"
                    disabled={authBusy}
                    className="liquid-glass-accent min-h-[46px] w-full rounded-xl px-4 text-xs font-semibold text-white disabled:opacity-50 transition-all inline-flex items-center justify-center gap-2"
                  >
                    <span>
                      {authBusy
                        ? 'Please wait...'
                        : authTab === 'signin'
                          ? 'Sign In · 3 ads/day'
                          : 'Create Account · 3 ads/day'}
                    </span>
                    <ArrowRight className="h-3.5 w-3.5" />
                  </button>
                </form>

                {(() => {
                  const effectiveAndroidSetup =
                    androidGoogleSetup || (authError ? getAndroidNativePackageInfo() : null);
                  if (!effectiveAndroidSetup) return null;
                  return (
                    <div className="liquid-glass-subtle rounded-2xl border-white/25 p-3.5 space-y-2.5 text-[11px] text-[#D4D4D8]">
                      <div className="flex items-start justify-between gap-2">
                        <p className="leading-relaxed">
                          <strong className="text-white">One-time Android Google Sign-In setup:</strong>{' '}
                          Open Firebase Console →{' '}
                          <span className="font-mono text-white">
                            Project Settings → Your apps → Add Android app
                          </span>{' '}
                          and register this package &amp; SHA-1:
                        </p>
                        {androidGoogleSetup && (
                          <button
                            type="button"
                            onClick={dismissAndroidGoogleSetup}
                            aria-label="Dismiss Android setup notice"
                            className="p-0.5 text-[#A1A1AA] hover:text-white shrink-0"
                          >
                            <X className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                      <div className="flex items-center justify-between gap-2 rounded-xl bg-black/45 border border-white/12 px-3 py-2">
                        <div className="min-w-0">
                          <span className="block text-[9px] uppercase tracking-wider text-[#71717A]">
                            Package Name
                          </span>
                          <code className="font-mono text-xs text-white truncate block">
                            {effectiveAndroidSetup.packageName}
                          </code>
                        </div>
                        <button
                          type="button"
                          onClick={() => copyValue('pkg', effectiveAndroidSetup.packageName)}
                          className="inline-flex items-center gap-1 rounded-lg bg-white/10 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-white/20 transition-colors shrink-0"
                        >
                          {copiedKey === 'pkg' ? (
                            <>
                              <Check className="h-3 w-3" />
                              <span>Copied</span>
                            </>
                          ) : (
                            <>
                              <Copy className="h-3 w-3" />
                              <span>Copy</span>
                            </>
                          )}
                        </button>
                      </div>
                      {effectiveAndroidSetup.sha1 && (
                        <div className="flex items-center justify-between gap-2 rounded-xl bg-black/45 border border-white/12 px-3 py-2">
                          <div className="min-w-0">
                            <span className="block text-[9px] uppercase tracking-wider text-[#71717A]">
                              APK SHA-1 Fingerprint
                            </span>
                            <code className="font-mono text-[11px] text-white truncate block">
                              {effectiveAndroidSetup.sha1}
                            </code>
                          </div>
                          <button
                            type="button"
                            onClick={() => copyValue('sha1', effectiveAndroidSetup.sha1)}
                            className="inline-flex items-center gap-1 rounded-lg bg-white/10 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-white/20 transition-colors shrink-0"
                          >
                            {copiedKey === 'sha1' ? (
                              <>
                                <Check className="h-3 w-3" />
                                <span>Copied</span>
                              </>
                            ) : (
                              <>
                                <Copy className="h-3 w-3" />
                                <span>Copy</span>
                              </>
                            )}
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })()}

                {unauthorizedDomain && (
                  <div className="liquid-glass-subtle rounded-2xl border-white/25 p-3.5 space-y-2.5 text-[11px] text-[#D4D4D8]">
                    <div className="flex items-start justify-between gap-2">
                      <p className="leading-relaxed">
                        <strong className="text-white">Authorize this site in Firebase:</strong>{' '}
                        Open Firebase Console →{' '}
                        <span className="font-mono text-white">
                          Authentication → Settings → Authorized domains
                        </span>{' '}
                        and add:
                      </p>
                      <button
                        type="button"
                        onClick={dismissUnauthorizedDomain}
                        aria-label="Dismiss domain notice"
                        className="p-0.5 text-[#A1A1AA] hover:text-white shrink-0"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </div>
                    <div className="flex items-center justify-between gap-2 rounded-xl bg-black/45 border border-white/12 px-3 py-2">
                      <code className="font-mono text-xs text-white truncate">
                        {unauthorizedDomain}
                      </code>
                      <button
                        type="button"
                        onClick={() => copyValue('domain', unauthorizedDomain)}
                        className="inline-flex items-center gap-1 rounded-lg bg-white/10 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-white/20 transition-colors shrink-0"
                      >
                        {copiedKey === 'domain' ? (
                          <>
                            <Check className="h-3 w-3" />
                            <span>Copied</span>
                          </>
                        ) : (
                          <>
                            <Copy className="h-3 w-3" />
                            <span>Copy</span>
                          </>
                        )}
                      </button>
                    </div>
                  </div>
                )}

                {authProviderNotice && authProviderNotice !== 'apple' && (
                  <div className="liquid-glass-subtle rounded-2xl border-white/20 p-3.5 space-y-2 text-[11px] text-[#D4D4D8]">
                    <div className="flex items-start justify-between gap-2">
                      <p className="leading-relaxed">
                        <strong className="text-white">Firebase Console setup:</strong> Open{' '}
                        <span className="font-mono text-white">Authentication → Sign-in method</span>{' '}
                        and enable{' '}
                        <span className="font-mono text-white">
                          {authProviderNotice === 'email' ? 'Email/Password' : 'Anonymous'}
                        </span>
                        .
                      </p>
                      <button
                        type="button"
                        onClick={dismissAuthProviderNotice}
                        aria-label="Dismiss setup notice"
                        className="p-0.5 text-[#A1A1AA] hover:text-white shrink-0"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                )}

                {/* Dedicated Guest Mode Section at the Bottom */}
                <div className="border-t border-white/10 pt-4 space-y-2.5">
                  <button
                    type="button"
                    disabled={authBusy}
                    onClick={() => void handleGuestLogin()}
                    className="liquid-glass-subtle min-h-[50px] w-full rounded-2xl px-4 text-sm font-semibold text-[#E4E4E7] hover:bg-white/[0.08] disabled:opacity-50 inline-flex items-center justify-between transition-colors"
                  >
                    <span className="inline-flex items-center gap-2">
                      <UserCheck className="h-4 w-4 text-[#A1A1AA]" />
                      <span>Continue as Guest</span>
                    </span>
                    <span className="font-mono text-[11px] text-[#A1A1AA] tabular-nums">
                      10 ads/day
                    </span>
                  </button>

                  <p className="text-xs leading-relaxed text-[#A1A1AA] px-1 text-center">
                    Guest readers see up to{' '}
                    <span className="font-mono font-semibold text-[#E4E4E7]">10 ads daily</span>.
                    Sign in with Google or Email to lower ads to just{' '}
                    <span className="font-mono font-semibold text-white">3 a day</span> and keep
                    your library synced.
                  </p>

                  {isStartupWelcome && (
                    <button
                      type="button"
                      onClick={onClose}
                      className="w-full py-1 text-center text-[11px] text-[#71717A] hover:text-[#D4D4D8] transition-colors"
                    >
                      Skip for now (offline / local mode · 10 ads/day)
                    </button>
                  )}
                </div>
              </div>
            )}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
