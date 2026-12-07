import React, {useEffect, useMemo, useRef, useState} from 'react';
import mudaiLogoImg from './assets/images/mudai_logo_1795991004306.jpg';
import {AnimatePresence, MotionConfig, motion} from 'motion/react';
import {EyeOff} from 'lucide-react';
import {
  BellNavIcon,
  CookieNavIcon,
  DiscoverNavIcon,
  LibraryNavIcon,
  ProfileNavIcon,
  SavedNavIcon,
  SettingsNavIcon,
  SourcesNavIcon,
  type NavIconProps,
} from './components/NavIcons';
import {AboutMudaiModal} from './components/AboutMudaiModal';
import {AuthAndUsernameModal} from './components/AuthAndUsernameModal';
import {ErrorBoundary} from './components/ErrorBoundary';
import {PerformanceSetupModal} from './components/PerformanceSetupModal';
import {AppUpdateBanner, OfflineIndicator} from './components/PWAInstallButton';
import {ReaderView} from './components/ReaderView';
import {SeriesDetailModal} from './components/SeriesDetailModal';
import {ShopModal} from './components/ShopModal';
import {SplashScreen} from './components/SplashScreen';
import {AppProvider, useApp} from './context/AppContext';
import {
  hasCompletedVisualModePrompt,
  isAndroidStandaloneWebView,
  isMobileOrTouchDevice,
  useSimpleMode,
} from './services/appearancePrefs';
import {triggerFeedback} from './services/feedbackService';
import {createMacReaderMotion, recordMacLaunchOrigin} from './services/macMotion';
import type {LocalPackRecord} from './services/offlineStore';
import {getIncognitoMode, setIncognitoMode, subscribeIncognitoMode} from './services/readerEnhancements';
import {dedupeChaptersForReader, resolveAdapter} from './services/sourceRegistry';
import type {
  AppTab,
  Chapter,
  LibraryItem,
  OfflineChapterMeta,
  ReleaseNotification,
  Series,
} from './types/reader';
import {DiscoverView} from './views/DiscoverView';
import {DownloadsView} from './views/DownloadsView';
import {LibraryView} from './views/LibraryView';
import {SettingsView} from './views/SettingsView';
import {SourcesView} from './views/SourcesView';
import {StatsView} from './views/StatsView';
import {UpdatesView} from './views/UpdatesView';

interface ActiveReaderSession {
  series: Series;
  chapters: Chapter[];
  chapterId: string;
  initialPage: number;
}

const MOBILE_NAV_ITEMS: Array<{
  id: AppTab;
  label: string;
  icon: React.ComponentType<NavIconProps>;
}> = [
  {id: 'library', label: 'Library', icon: LibraryNavIcon},
  {id: 'discover', label: 'Discover', icon: DiscoverNavIcon},
  {id: 'downloads', label: 'Downloads', icon: SavedNavIcon},
  {id: 'sources', label: 'Sources', icon: SourcesNavIcon},
  {id: 'stats', label: 'Profile', icon: ProfileNavIcon},
];

const VIEW_TITLES: Record<AppTab, string> = {
  library: 'Library',
  discover: 'Discover',
  downloads: 'Downloads',
  updates: 'Updates',
  sources: 'Extension stores',
  stats: 'Profile & Stats',
  settings: 'Settings',
};

const SPRING_NAV = {type: 'spring' as const, stiffness: 390, damping: 32, mass: 0.78};
const SPRING_ICON = {type: 'spring' as const, stiffness: 460, damping: 28};
const EASE_FLOW = [0.22, 1, 0.36, 1] as const;

const MudaiLogoMark: React.FC<{compact?: boolean}> = ({compact = false}) => (
  <span className="inline-flex items-center gap-2.5 min-w-0">
    <span className="h-10 w-10 shrink-0 overflow-hidden rounded-full bg-[#F7F6F2] ring-1 ring-white/30 shadow-[0_8px_20px_rgba(0,0,0,0.45)]">
      <img
        src={mudaiLogoImg}
        alt="Mudai"
        className="h-full w-full object-cover"
      />
    </span>
    {!compact && (
      <span className="truncate text-lg font-bold tracking-tight liquid-text-shimmer-silver">
        Mudai
      </span>
    )}
  </span>
);

function isMobileOrTabletDevice(): boolean {
  if (typeof window === 'undefined') return false;
  const ua = (navigator.userAgent || '').toLowerCase();
  const isMobileOrTabletUA =
    /android|iphone|ipad|ipod|mobile|tablet|silk|kindle|playbook|mudaiandroid/.test(ua);
  // Modern iPadOS reports MacIntel with touch points > 1
  const isIPadOS = navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1;
  const isCoarsePointer = window.matchMedia?.('(pointer: coarse)').matches ?? false;
  return isMobileOrTabletUA || isIPadOS || (isCoarsePointer && window.innerWidth <= 1366);
}

const ReaderShell: React.FC = () => {
  const {
    user,
    authReady,
    needsUsernameClaim,
    library,
    extensions,
    extensionUpdates,
    settings,
    updates,
    offlineChapters,
    toasts,
    notify,
  } = useApp();

  const [showSplash, setShowSplash] = useState<boolean>(() => isMobileOrTabletDevice());
  const [activeTab, setActiveTab] = useState<AppTab>('library');
  const [navGlowBurst, setNavGlowBurst] = useState<{tab: AppTab; nonce: number} | null>(null);
  const [discoverSourceId, setDiscoverSourceId] = useState<string>('all');
  const [selectedSeries, setSelectedSeries] = useState<Series | null>(null);
  const [readerSession, setReaderSession] = useState<ActiveReaderSession | null>(null);

  const [aboutOpen, setAboutOpen] = useState(false);
  const [shopOpen, setShopOpen] = useState(false);
  const [shopInitialTab, setShopInitialTab] = useState<'buy' | 'redeem'>('buy');
  const [cookieTapNonce, setCookieTapNonce] = useState(0);
  const openShop = (tab: 'buy' | 'redeem' = 'buy') => {
    setCookieTapNonce((n) => n + 1);
    setShopInitialTab(tab);
    setShopOpen(true);
  };
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [isStartupWelcome, setIsStartupWelcome] = useState(false);
  const [startupAuthHandled, setStartupAuthHandled] = useState(false);
  const [forceUsernameModal, setForceUsernameModal] = useState(false);
  const [dismissedUsernamePromptUid, setDismissedUsernamePromptUid] = useState<string | null>(null);
  const [incognitoActive, setIncognitoActive] = useState<boolean>(getIncognitoMode);
  const [simpleMode] = useSimpleMode();
  const isAndroidNative = useMemo(() => isAndroidStandaloneWebView(), []);
  const isMobileDevice = useMemo(() => isMobileOrTouchDevice(), []);
  const [visualModePromptOpen, setVisualModePromptOpen] = useState<boolean>(
    () => !hasCompletedVisualModePrompt(),
  );

  useEffect(() => subscribeIncognitoMode(setIncognitoActive), []);

  const unreadUpdates = useMemo(() => updates.filter((u) => !u.seen).length, [updates]);
  const downloadedCount = useMemo(() => Object.keys(offlineChapters).length, [offlineChapters]);
  const extensionUpdateCount = extensionUpdates.length;
  const readerMotion = useMemo(
    () => createMacReaderMotion(),
    [readerSession?.series.id, readerSession?.chapterId],
  );

  // Sync authentic macOS Suck audio with window open & close transitions
  const prevOverlayStateRef = useRef({
    series: false,
    reader: false,
    about: false,
    shop: false,
    auth: false,
  });

  useEffect(() => {
    const prev = prevOverlayStateRef.current;
    const next = {
      series: Boolean(selectedSeries),
      reader: Boolean(readerSession),
      about: aboutOpen,
      shop: shopOpen,
      auth: authModalOpen && !isStartupWelcome,
    };

    const opened =
      (!prev.series && next.series) ||
      (!prev.reader && next.reader) ||
      (!prev.about && next.about) ||
      (!prev.shop && next.shop) ||
      (!prev.auth && next.auth);
    const closed =
      (prev.series && !next.series) ||
      (prev.reader && !next.reader) ||
      (prev.about && !next.about) ||
      (prev.shop && !next.shop) ||
      (prev.auth && !next.auth);

    prevOverlayStateRef.current = next;

    if (opened) {
      triggerFeedback('suckOpen');
    } else if (closed) {
      triggerFeedback('suckClose');
    }
  }, [selectedSeries, readerSession, aboutOpen, shopOpen, authModalOpen, isStartupWelcome]);

  // Smooth Escape key dismissal for the topmost open sheet or drawer
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (readerSession) return; // Reader handles its own keyboard navigation
      if (aboutOpen) {
        setAboutOpen(false);
      } else if (shopOpen) {
        setShopOpen(false);
        setShopInitialTab('buy');
      } else if (authModalOpen && !forceUsernameModal) {
        setAuthModalOpen(false);
        setIsStartupWelcome(false);
      } else if (selectedSeries) {
        setSelectedSeries(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [readerSession, aboutOpen, shopOpen, authModalOpen, forceUsernameModal, selectedSeries]);

  // Show Sign Up / Sign In modal right when opening Mudai if not signed in yet
  // (wait until first-time Smooth/Glass visual setup prompt is completed)
  useEffect(() => {
    if (showSplash || visualModePromptOpen || !authReady || startupAuthHandled) return;
    setStartupAuthHandled(true);
    if (!user) {
      setIsStartupWelcome(true);
      setForceUsernameModal(false);
      setAuthModalOpen(true);
    }
  }, [showSplash, visualModePromptOpen, authReady, user, startupAuthHandled]);

  // Direct newly signed-in users (Google, Apple, Email, Guest) straight to Display Name + @username setup
  useEffect(() => {
    if (needsUsernameClaim && user && dismissedUsernamePromptUid !== user.uid) {
      setForceUsernameModal(true);
      setAuthModalOpen(true);
    }
  }, [needsUsernameClaim, user, dismissedUsernamePromptUid]);

  // Auto-hide scrollbars globally on desktop only (mobile already uses native overlay scrollbars;
  // mutating classList on <html> during touch scrolling triggers costly style recalcs on phones)
  useEffect(() => {
    if (isMobileDevice || isAndroidNative || simpleMode) return;
    const scrollTimers = new WeakMap<HTMLElement, number>();
    const onAnyScroll = (e: Event) => {
      const rawTarget = e.target;
      const el: HTMLElement =
        rawTarget === document || rawTarget === window || !(rawTarget instanceof HTMLElement)
          ? document.documentElement
          : rawTarget;

      el.classList.add('mudai-scrolling');
      const prev = scrollTimers.get(el);
      if (prev) window.clearTimeout(prev);
      const id = window.setTimeout(() => {
        el.classList.remove('mudai-scrolling');
        scrollTimers.delete(el);
      }, 900);
      scrollTimers.set(el, id);
    };

    document.addEventListener('scroll', onAnyScroll, {capture: true, passive: true});
    window.addEventListener('scroll', onAnyScroll, {passive: true});
    return () => {
      document.removeEventListener('scroll', onAnyScroll, {capture: true});
      window.removeEventListener('scroll', onAnyScroll);
    };
  }, [isMobileDevice, isAndroidNative, simpleMode]);

  const handleSelectTab = (tab: AppTab) => {
    triggerFeedback('nav');
    setActiveTab(tab);
    setNavGlowBurst({tab, nonce: Date.now()});
  };

  // Zero-reflow 120fps tactile 3D liquid-lens bulge, pooled GPU tap bloom, luminous flash & sound/haptics
  useEffect(() => {
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
    let pressedEl: HTMLElement | null = null;
    let pressedClearTimer = 0;
    let downX = 0;
    let downY = 0;

    // Fixed reusable pool of 3 GPU tap-bloom nodes (zero DOM allocation or GC per tap)
    const bloomPool: HTMLSpanElement[] = [];
    let bloomIndex = 0;

    const fireTapBloom = (x: number, y: number) => {
      if (simpleMode || reducedMotion.matches) return;
      if (x === 0 && y === 0) return;
      let node = bloomPool[bloomIndex];
      if (!node) {
        node = document.createElement('span');
        node.className = 'liquid-click-bloom';
        node.setAttribute('aria-hidden', 'true');
        document.body.appendChild(node);
        bloomPool[bloomIndex] = node;
      }
      bloomIndex = (bloomIndex + 1) % 3;

      if (typeof node.animate === 'function') {
        node.getAnimations().forEach((anim) => anim.cancel());
        node.animate(
          [
            {transform: `translate3d(${x}px, ${y}px, 0) scale3d(0.32, 0.32, 1)`, opacity: 0.78},
            {transform: `translate3d(${x}px, ${y}px, 0) scale3d(2.35, 2.35, 1)`, opacity: 0},
          ],
          {duration: 440, easing: 'cubic-bezier(0.22, 1, 0.36, 1)', fill: 'forwards'},
        );
      }
    };

    const releasePressed3D = () => {
      if (pressedClearTimer) {
        window.clearTimeout(pressedClearTimer);
        pressedClearTimer = 0;
      }
      if (!pressedEl) return;
      const el = pressedEl;
      pressedEl = null;
      el.removeAttribute('data-liquid-pressed');
      el.style.setProperty('--g-active', '0');
      el.style.setProperty('--rx', '0deg');
      el.style.setProperty('--ry', '0deg');
      el.style.setProperty('--tx', '0px');
      el.style.setProperty('--ty', '0px');
      el.style.setProperty('--bx', '0px');
      el.style.setProperty('--by', '0px');
      el.style.setProperty('--brx', '0deg');
      el.style.setProperty('--bry', '0deg');
    };

    const TILT_SELECTOR =
      '.liquid-glass-interactive, .liquid-cookie-card, .liquid-hover-group, .liquid-glass-accent, button.liquid-glass-subtle, a.liquid-glass-subtle, [role="button"].liquid-glass-subtle, .liquid-cookie-btn, button.liquid-search-bar, .liquid-hud-btn, .liquid-nav-btn, .liquid-segment-track button, .liquid-switch-track';

    const onDocumentPointerDown = (e: PointerEvent) => {
      if (!e.isTrusted) return;
      downX = e.clientX;
      downY = e.clientY;
      const target = e.target as HTMLElement | null;
      if (!simpleMode) {
        recordMacLaunchOrigin(e.clientX, e.clientY, target);
      }
      if (simpleMode || reducedMotion.matches) return;

      const tiltTarget = target?.closest(TILT_SELECTOR) as HTMLElement | null;
      if (!tiltTarget || (tiltTarget as HTMLButtonElement).disabled) return;

      releasePressed3D();
      const rect = tiltTarget.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;

      const px = Math.min(rect.width, Math.max(0, e.clientX - rect.left));
      const py = Math.min(rect.height, Math.max(0, e.clientY - rect.top));
      const nx = px / rect.width - 0.5;
      const ny = py / rect.height - 0.5;
      const angle = Math.round((Math.atan2(ny, nx) * 180) / Math.PI + 90);

      pressedEl = tiltTarget;
      tiltTarget.setAttribute('data-liquid-pressed', 'true');
      tiltTarget.style.setProperty('--gx', `${Math.round(px)}px`);
      tiltTarget.style.setProperty('--gy', `${Math.round(py)}px`);
      tiltTarget.style.setProperty('--ga', `${angle}deg`);
      tiltTarget.style.setProperty('--g-active', '1');

      const isCard =
        tiltTarget.classList.contains('liquid-glass-interactive') ||
        tiltTarget.classList.contains('liquid-cookie-card') ||
        tiltTarget.classList.contains('liquid-hover-group');

      if (isCard) {
        // Tactile 3D liquid-lens bulge & tilt toward finger/pointer (pure GPU transform)
        tiltTarget.style.setProperty('--rx', `${(-ny * 7.5).toFixed(2)}deg`);
        tiltTarget.style.setProperty('--ry', `${(nx * 7.5).toFixed(2)}deg`);
        tiltTarget.style.setProperty('--tx', `${(nx * 3).toFixed(2)}px`);
        tiltTarget.style.setProperty('--ty', `${(ny * 2.5).toFixed(2)}px`);
      } else {
        tiltTarget.style.setProperty('--brx', `${(-ny * 5.5).toFixed(2)}deg`);
        tiltTarget.style.setProperty('--bry', `${(nx * 5.5).toFixed(2)}deg`);
        tiltTarget.style.setProperty('--bx', `${(nx * 2.5).toFixed(2)}px`);
        tiltTarget.style.setProperty('--by', `${(ny * 1.8).toFixed(2)}px`);
      }

      pressedClearTimer = window.setTimeout(releasePressed3D, 420);
    };

    // Immediately yield bulge/tilt if finger starts scrolling (>8px drag) so scrolling stays 120fps
    const onTouchScrollCancel = (e: PointerEvent) => {
      if (!pressedEl || e.pointerType === 'mouse') return;
      if (Math.abs(e.clientX - downX) > 8 || Math.abs(e.clientY - downY) > 8) {
        releasePressed3D();
      }
    };

    const onDocumentPointerUp = () => {
      if (pressedEl) {
        if (pressedClearTimer) window.clearTimeout(pressedClearTimer);
        pressedClearTimer = window.setTimeout(releasePressed3D, 150);
      }
    };

    const onDocumentClick = (e: MouseEvent) => {
      if (!e.isTrusted) return;
      const target = e.target as HTMLElement | null;
      if (!simpleMode) {
        recordMacLaunchOrigin(e.clientX, e.clientY, target);
      }

      const interactive = target?.closest(
        'button, [role="button"], [role="switch"], a[href]',
      ) as HTMLElement | null;
      if (!interactive) return;
      if ((interactive as HTMLButtonElement).disabled) return;
      if (interactive.getAttribute('aria-disabled') === 'true') return;

      if (!simpleMode && !reducedMotion.matches) {
        // Zero-reflow GPU luminous flash on the tapped control
        if (typeof interactive.animate === 'function') {
          interactive.animate(
            [
              {filter: 'brightness(1.24)'},
              {filter: 'brightness(1.08)', offset: 0.45},
              {filter: 'brightness(1)'},
            ],
            {duration: 340, easing: 'cubic-bezier(0.16, 1, 0.3, 1)'},
          );
        }
        fireTapBloom(e.clientX, e.clientY);
      }

      if (interactive.getAttribute('role') === 'switch') {
        const wasChecked = interactive.getAttribute('aria-checked') === 'true';
        triggerFeedback(wasChecked ? 'toggleOff' : 'toggleOn');
        return;
      }
      triggerFeedback('tap');
    };

    document.addEventListener('pointerdown', onDocumentPointerDown, {passive: true, capture: true});
    document.addEventListener('pointermove', onTouchScrollCancel, {passive: true, capture: true});
    document.addEventListener('pointerup', onDocumentPointerUp, {passive: true, capture: true});
    document.addEventListener('pointercancel', releasePressed3D, {passive: true, capture: true});
    document.addEventListener('click', onDocumentClick, {passive: true});
    return () => {
      releasePressed3D();
      bloomPool.forEach((node) => node.remove());
      document.removeEventListener('pointerdown', onDocumentPointerDown, {capture: true});
      document.removeEventListener('pointermove', onTouchScrollCancel, {capture: true});
      document.removeEventListener('pointerup', onDocumentPointerUp, {capture: true});
      document.removeEventListener('pointercancel', releasePressed3D, {capture: true});
      document.removeEventListener('click', onDocumentClick);
    };
  }, [simpleMode]);

  // Zero-rerender 3D Apple Liquid Glass mouse hover perspective tilt & specular rim (GPU transform only)
  useEffect(() => {
    if (typeof window === 'undefined' || simpleMode) return;
    const finePointer = window.matchMedia('(hover: hover) and (pointer: fine)');
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
    if (!finePointer.matches || reducedMotion.matches) return;

    let activeEl: HTMLElement | null = null;
    let activeBtn: HTMLElement | null = null;
    let cachedBackdrop: HTMLElement | null = null;
    let rafId = 0;
    let lastX = 0;
    let lastY = 0;

    const BTN_SELECTOR =
      '.liquid-glass-accent, button.liquid-glass-subtle, a.liquid-glass-subtle, [role="button"].liquid-glass-subtle, .liquid-cookie-btn, .liquid-hud-btn, .liquid-nav-btn';

    const clearEl = (el: HTMLElement | null) => {
      if (!el) return;
      el.style.setProperty('--g-active', '0');
      el.style.setProperty('--rx', '0deg');
      el.style.setProperty('--ry', '0deg');
      el.style.setProperty('--tx', '0px');
      el.style.setProperty('--ty', '0px');
      el.style.setProperty('--sc', '1');
      el.style.removeProperty('--ga');
    };

    const clearBtn = (el: HTMLElement | null) => {
      if (!el) return;
      el.style.setProperty('--g-active', '0');
      el.style.setProperty('--bx', '0px');
      el.style.setProperty('--by', '0px');
      el.style.setProperty('--brx', '0deg');
      el.style.setProperty('--bry', '0deg');
      el.style.removeProperty('--ga');
    };

    const updateSpecular = () => {
      rafId = 0;

      if (!cachedBackdrop || !cachedBackdrop.isConnected) {
        cachedBackdrop = document.querySelector('.liquid-prism-backdrop') as HTMLElement | null;
      }
      if (cachedBackdrop && window.innerWidth > 0 && window.innerHeight > 0) {
        const vx = lastX / window.innerWidth - 0.5;
        const vy = lastY / window.innerHeight - 0.5;
        cachedBackdrop.style.transform = `translate3d(${(-vx * 18).toFixed(1)}px, ${(-vy * 14).toFixed(1)}px, 0)`;
      }

      if (activeEl) {
        const rect = activeEl.getBoundingClientRect();
        if (rect.width > 0 && rect.height > 0) {
          const px = Math.min(rect.width, Math.max(0, lastX - rect.left));
          const py = Math.min(rect.height, Math.max(0, lastY - rect.top));
          const nx = px / rect.width - 0.5;
          const ny = py / rect.height - 0.5;
          const angle = Math.round((Math.atan2(ny, nx) * 180) / Math.PI + 90);

          activeEl.style.setProperty('--gx', `${Math.round(px)}px`);
          activeEl.style.setProperty('--gy', `${Math.round(py)}px`);
          activeEl.style.setProperty('--g-active', '1');
          activeEl.style.setProperty('--ga', `${angle}deg`);

          const isStrong3D =
            activeEl.classList.contains('liquid-glass-interactive') ||
            activeEl.classList.contains('liquid-cookie-card');
          const isFlatSearch = activeEl.classList.contains('liquid-search-bar');

          if (isStrong3D) {
            activeEl.style.setProperty('--rx', `${(-ny * 7.5).toFixed(2)}deg`);
            activeEl.style.setProperty('--ry', `${(nx * 7.5).toFixed(2)}deg`);
            activeEl.style.setProperty('--tx', `${(nx * 3.5).toFixed(2)}px`);
            activeEl.style.setProperty('--ty', `${(ny * 3.5).toFixed(2)}px`);
          } else if (!isFlatSearch) {
            activeEl.style.setProperty('--rx', `${(-ny * 2.2).toFixed(2)}deg`);
            activeEl.style.setProperty('--ry', `${(nx * 2.2).toFixed(2)}deg`);
          }
        }
      }

      if (activeBtn && activeBtn !== activeEl) {
        const rect = activeBtn.getBoundingClientRect();
        if (rect.width > 0 && rect.height > 0) {
          const px = Math.min(rect.width, Math.max(0, lastX - rect.left));
          const py = Math.min(rect.height, Math.max(0, lastY - rect.top));
          const nx = px / rect.width - 0.5;
          const ny = py / rect.height - 0.5;
          const angle = Math.round((Math.atan2(ny, nx) * 180) / Math.PI + 90);

          activeBtn.style.setProperty('--gx', `${Math.round(px)}px`);
          activeBtn.style.setProperty('--gy', `${Math.round(py)}px`);
          activeBtn.style.setProperty('--g-active', '1');
          activeBtn.style.setProperty('--ga', `${angle}deg`);

          if (!activeBtn.classList.contains('liquid-nav-btn')) {
            activeBtn.style.setProperty('--bx', `${(nx * 3).toFixed(2)}px`);
            activeBtn.style.setProperty('--by', `${(ny * 2.2).toFixed(2)}px`);
            activeBtn.style.setProperty('--brx', `${(-ny * 5).toFixed(2)}deg`);
            activeBtn.style.setProperty('--bry', `${(nx * 5).toFixed(2)}deg`);
          }
        }
      }
    };

    const onPointerMove = (e: PointerEvent) => {
      if (e.pointerType !== 'mouse') return;
      const target = e.target as HTMLElement | null;
      const glass = target?.closest(
        '.liquid-search-bar, .liquid-glass-interactive, .liquid-cookie-card, .liquid-glass',
      ) as HTMLElement | null;
      const btn = target?.closest(BTN_SELECTOR) as HTMLElement | null;

      if (glass !== activeEl) {
        clearEl(activeEl);
        activeEl = glass;
      }
      if (btn !== activeBtn) {
        clearBtn(activeBtn);
        activeBtn = btn;
      }
      lastX = e.clientX;
      lastY = e.clientY;
      if (!rafId) {
        rafId = requestAnimationFrame(updateSpecular);
      }
    };

    let lastHoveredTarget: HTMLElement | null = null;
    const onPointerOver = (e: PointerEvent) => {
      if (e.pointerType !== 'mouse') return;
      const target = e.target as HTMLElement | null;
      const interactive = target?.closest(
        `.liquid-hover-group, ${BTN_SELECTOR}`,
      ) as HTMLElement | null;
      if (interactive !== lastHoveredTarget) {
        lastHoveredTarget = interactive;
        if (interactive && !(interactive as HTMLButtonElement).disabled) {
          triggerFeedback('hover');
        }
      }
    };

    const onPointerLeaveWindow = () => {
      clearEl(activeEl);
      clearBtn(activeBtn);
      activeEl = null;
      activeBtn = null;
      lastHoveredTarget = null;
      if (cachedBackdrop && cachedBackdrop.isConnected) {
        cachedBackdrop.style.transform = 'translate3d(0, 0, 0)';
      }
    };

    window.addEventListener('pointermove', onPointerMove, {passive: true});
    document.addEventListener('pointerover', onPointerOver, {passive: true});
    window.addEventListener('pointerleave', onPointerLeaveWindow, {passive: true});
    return () => {
      if (rafId) cancelAnimationFrame(rafId);
      clearEl(activeEl);
      clearBtn(activeBtn);
      window.removeEventListener('pointermove', onPointerMove);
      document.removeEventListener('pointerover', onPointerOver);
      window.removeEventListener('pointerleave', onPointerLeaveWindow);
    };
  }, [simpleMode]);

  const handleOpenReader = (
    series: Series,
    chapters: Chapter[],
    chapterId: string,
    initialPage = 0,
  ) => {
    setReaderSession({series, chapters, chapterId, initialPage});
  };

  // Opens any downloaded chapter directly from IndexedDB with zero network calls
  const handleOpenOfflineChapter = (meta: OfflineChapterMeta) => {
    const lib = library[meta.seriesId];
    const siblingMetas = Object.values(offlineChapters)
      .filter((c) => c.seriesId === meta.seriesId)
      .sort((a, b) => {
        const na = parseFloat(a.chapterNumber);
        const nb = parseFloat(b.chapterNumber);
        if (!Number.isNaN(na) && !Number.isNaN(nb)) return na - nb;
        return a.chapterNumber.localeCompare(b.chapterNumber);
      });

    const offlineChapterList: Chapter[] = siblingMetas.map((c) => ({
      id: c.chapterId,
      seriesId: c.seriesId,
      sourceId: c.sourceId,
      number: c.chapterNumber,
      title: c.chapterTitle,
      publishedAt: new Date(c.downloadedAt).toISOString(),
      pageCount: c.pageCount,
      language: 'en',
      scanlator: 'Offline Copy',
    }));

    const seriesObj: Series = {
      id: meta.seriesId,
      sourceId: meta.sourceId,
      title: lib?.title || meta.seriesTitle,
      englishTitle: lib?.englishTitle || meta.seriesEnglishTitle,
      originalTitle: lib?.originalTitle || meta.seriesOriginalTitle,
      author: lib?.author || meta.author || 'Unknown Author',
      format: lib?.format || meta.format || 'manhwa',
      status: lib?.shelf === 'completed' ? 'completed' : 'ongoing',
      genres: lib?.genres || [],
      coverUrl: meta.coverDataUrl || lib?.coverUrl || meta.coverUrl || '',
      synopsis: 'Reading from offline device storage.',
      chapterCount: offlineChapterList.length,
      updatedAt: new Date(meta.downloadedAt).toISOString(),
    };

    const resumePage =
      lib?.lastChapterId === meta.chapterId && lib.lastPage > 0 ? lib.lastPage : 0;

    setReaderSession({
      series: seriesObj,
      chapters: offlineChapterList,
      chapterId: meta.chapterId,
      initialPage: resumePage,
    });
  };

  const handleOpenLocalPack = (pack: LocalPackRecord) => {
    const seriesObj: Series = {
      id: pack.seriesId,
      sourceId: 'local',
      title: pack.title,
      author: pack.author,
      format: pack.format,
      status: 'completed',
      genres: pack.genres.length ? pack.genres : ['Local'],
      coverUrl: '',
      synopsis: 'Local offline chapter pack.',
      chapterCount: 1,
      updatedAt: new Date(pack.createdAt).toISOString(),
    };

    const chapterObj: Chapter = {
      id: pack.id,
      seriesId: pack.seriesId,
      sourceId: 'local',
      number: pack.chapterNumber,
      title: pack.chapterTitle,
      publishedAt: new Date(pack.createdAt).toISOString(),
      pageCount: pack.blobs.length,
      language: 'en',
      scanlator: 'Local Import',
    };

    setReaderSession({
      series: seriesObj,
      chapters: [chapterObj],
      chapterId: chapterObj.id,
      initialPage: 0,
    });
  };

  const handleQuickResume = async (item: LibraryItem) => {
    try {
      const adapter = resolveAdapter(item.sourceId, extensions);
      const rawChapters = await adapter.getChapters(item.seriesId);
      const filtered = dedupeChaptersForReader(
        rawChapters,
        settings.preferredScanlators || [],
        settings.blockedScanlators || [],
      );
      const chapters = filtered.length > 0 ? filtered : rawChapters;
      if (!chapters.length) {
        notify('No readable chapters found for this title.', 'error');
        return;
      }
      const targetChapter =
        chapters.find((c) => c.id === item.lastChapterId) ??
        rawChapters.find((c) => c.id === item.lastChapterId) ??
        chapters[0];

      const seriesObj: Series = {
        id: item.seriesId,
        sourceId: item.sourceId,
        title: item.title,
        englishTitle: item.englishTitle,
        originalTitle: item.originalTitle,
        author: item.author,
        format: item.format,
        status: item.shelf === 'completed' ? 'completed' : 'ongoing',
        genres: item.genres,
        coverUrl: item.coverUrl,
        synopsis: '',
        chapterCount: chapters.length,
        updatedAt: new Date(item.updatedAt).toISOString(),
      };

      setReaderSession({
        series: seriesObj,
        chapters,
        chapterId: targetChapter.id,
        initialPage: targetChapter.id === item.lastChapterId ? item.lastPage : 0,
      });
    } catch {
      const offlineForSeries = Object.values(offlineChapters).filter(
        (m) => m.seriesId === item.seriesId,
      );
      if (offlineForSeries.length > 0) {
        const target =
          offlineForSeries.find((m) => m.chapterId === item.lastChapterId) ?? offlineForSeries[0];
        handleOpenOfflineChapter(target);
        return;
      }
      notify('Offline: open Downloads tab to read your saved chapters.', 'error');
    }
  };

  const handleOpenRelease = async (rel: ReleaseNotification) => {
    try {
      const adapter = resolveAdapter(rel.sourceId, extensions);
      const [seriesFound, chapters] = await Promise.all([
        adapter.getSeriesById(rel.seriesId),
        adapter.getChapters(rel.seriesId),
      ]);
      const seriesObj: Series = seriesFound ?? {
        id: rel.seriesId,
        sourceId: rel.sourceId,
        title: rel.seriesTitle,
        author: 'Unknown',
        format: 'manhwa',
        status: 'ongoing',
        genres: [],
        coverUrl: rel.coverUrl,
        synopsis: '',
        updatedAt: rel.publishedAt,
      };
      const chapterList = chapters.length
        ? dedupeChaptersForReader(
            chapters,
            settings.preferredScanlators || [],
            settings.blockedScanlators || [],
          )
        : [
            {
              id: rel.chapterId,
              seriesId: rel.seriesId,
              sourceId: rel.sourceId,
              number: rel.chapterNumber,
              title: rel.chapterTitle,
              publishedAt: rel.publishedAt,
              pageCount: 0,
              language: 'en',
            },
          ];
      setReaderSession({
        series: seriesObj,
        chapters: chapterList.length ? chapterList : chapters,
        chapterId: rel.chapterId,
        initialPage: 0,
      });
    } catch {
      notify('Unable to open chapter release right now.', 'error');
    }
  };

  return (
    <MotionConfig reducedMotion={simpleMode ? 'always' : 'user'}>
      <div className="liquid-ambient-canvas min-h-[100dvh] w-full text-[#F5F7FA] flex flex-col">
        {/* Ambient drifting caustic orbs (0ms blur cost, identical in preview & standalone Android; omitted in Smooth Mode) */}
        {!simpleMode && (
          <div aria-hidden="true" className="liquid-prism-backdrop">
            <div className="liquid-prism-orb liquid-prism-orb-blue" />
            <div className="liquid-prism-orb liquid-prism-orb-violet" />
            <div className="liquid-prism-orb liquid-prism-orb-warm" />
          </div>
        )}
        {showSplash && <SplashScreen onDone={() => setShowSplash(false)} />}
        <AppUpdateBanner />
        <OfflineIndicator onOpenDownloads={() => setActiveTab('downloads')} />

        {/* Unified Floating Liquid Glass Top Capsule (identical in preview & standalone Android) */}
        <header className="mudai-top-bar-shell sticky top-0 z-30 w-full pointer-events-none px-3 pt-2.5 pb-1 pt-safe">
          <div className="liquid-glass-lens pointer-events-auto mx-auto flex min-h-[60px] w-full max-w-2xl items-center justify-between gap-2.5 rounded-full pl-2.5 pr-2 py-1.5">
            <div className="flex items-center gap-3 min-w-0">
              <motion.button
                type="button"
                whileTap={simpleMode ? undefined : {scale: 0.9}}
                transition={SPRING_ICON}
                onClick={() => setAboutOpen(true)}
                aria-label="About Mudai"
                className={`inline-flex items-center rounded-full focus-visible:outline-none ${
                  aboutOpen ? 'ring-2 ring-white/55' : ''
                }`}
              >
                <MudaiLogoMark compact />
              </motion.button>
              <div className="relative flex items-center min-w-0 h-[28px] overflow-hidden">
                <AnimatePresence mode="popLayout" initial={false}>
                  <motion.h1
                    key={activeTab}
                    initial={simpleMode ? false : {opacity: 0, y: 7}}
                    animate={{opacity: 1, y: 0}}
                    exit={simpleMode ? undefined : {opacity: 0, y: -7}}
                    transition={{duration: simpleMode ? 0 : 0.18, ease: EASE_FLOW}}
                    className="truncate text-[19px] font-bold tracking-tight liquid-text-shimmer-silver"
                  >
                    {activeTab === 'library' ? 'Mudai' : VIEW_TITLES[activeTab]}
                  </motion.h1>
                </AnimatePresence>
              </div>
            </div>

            <div className="flex items-center gap-1 shrink-0">
              {incognitoActive && (
                <motion.button
                  type="button"
                  whileTap={simpleMode ? undefined : {scale: 0.93}}
                  transition={SPRING_ICON}
                  onClick={() => {
                    setIncognitoMode(false);
                    notify('Incognito Mode turned off.');
                  }}
                  aria-label="Turn off Incognito Mode"
                  title="Incognito active — tap to turn off"
                  className="liquid-glass-subtle mr-1 inline-flex min-h-[38px] items-center gap-1.5 rounded-full border border-white/20 px-3 text-xs font-semibold text-[#F4F4F5]"
                >
                  <EyeOff className="h-3.5 w-3.5" />
                  <span>Incognito</span>
                </motion.button>
              )}
              {(() => {
                const cookieActive = shopOpen;
                const updatesActive = activeTab === 'updates' && !shopOpen;
                const settingsActive = activeTab === 'settings' && !shopOpen;
                const bellTapKey =
                  navGlowBurst?.tab === 'updates' ? navGlowBurst.nonce : updatesActive ? 1 : 0;
                return (
                  <>
                    <motion.button
                      type="button"
                      whileTap={simpleMode ? undefined : {scale: 0.88}}
                      transition={SPRING_ICON}
                      onClick={() => openShop('buy')}
                      aria-label="Buy Me a Cookie"
                      aria-pressed={cookieActive}
                      className={`relative flex h-[44px] w-[44px] items-center justify-center rounded-full transition-colors ${
                        cookieActive
                          ? 'text-amber-300'
                          : 'text-amber-400 hover:bg-white/[0.08] hover:text-amber-300'
                      }`}
                    >
                      {cookieActive && (
                        <motion.span
                          layoutId="top-bar-active-pill"
                          transition={SPRING_NAV}
                          className="liquid-top-pill-amber absolute inset-0 rounded-full"
                        />
                      )}
                      <motion.span
                        key={simpleMode ? 'cookie-static' : `cookie-${cookieTapNonce}-${cookieActive}`}
                        initial={false}
                        animate={
                          simpleMode
                            ? {scale: 1, rotate: 0}
                            : cookieActive
                              ? {scale: [0.84, 1.18, 1.05], rotate: [0, -10, 7, 0]}
                              : {scale: 1, rotate: 0}
                        }
                        transition={{duration: 0.36, ease: EASE_FLOW}}
                        className="relative z-10 inline-flex items-center justify-center"
                      >
                        <CookieNavIcon
                          active={cookieActive}
                          className="h-[22px] w-[22px] liquid-icon-glow-gold"
                        />
                      </motion.span>
                    </motion.button>

                    <motion.button
                      type="button"
                      whileTap={simpleMode ? undefined : {scale: 0.88}}
                      transition={SPRING_ICON}
                      onClick={() => handleSelectTab('updates')}
                      aria-label="Release updates"
                      aria-current={updatesActive ? 'page' : undefined}
                      className={`relative flex h-[44px] w-[44px] items-center justify-center rounded-full transition-colors ${
                        updatesActive
                          ? 'text-white'
                          : 'text-[#A1A1AA] hover:bg-white/[0.08] hover:text-white'
                      }`}
                    >
                      {!simpleMode && navGlowBurst?.tab === 'updates' && (
                        <span
                          key={navGlowBurst.nonce}
                          aria-hidden="true"
                          className="liquid-nav-glow-burst"
                        />
                      )}
                      {updatesActive && (
                        <motion.span
                          layoutId="top-bar-active-pill"
                          transition={SPRING_NAV}
                          className="liquid-top-pill-glass absolute inset-0 rounded-full"
                        />
                      )}
                      <motion.span
                        key={simpleMode ? 'bell-static' : `bell-${bellTapKey}-${updatesActive}`}
                        initial={false}
                        animate={
                          simpleMode
                            ? {scale: 1, rotate: 0}
                            : updatesActive
                              ? {scale: [0.88, 1.14, 1.04], rotate: [0, -16, 14, -9, 4, 0]}
                              : {scale: 1, rotate: 0}
                        }
                        transition={{duration: 0.44, ease: EASE_FLOW}}
                        style={{transformOrigin: '50% 18%'}}
                        className="relative z-10 inline-flex items-center justify-center"
                      >
                        <BellNavIcon
                          active={updatesActive}
                          className={`h-[22px] w-[22px] ${updatesActive ? 'liquid-nav-icon-glow text-white' : ''}`}
                        />
                      </motion.span>
                      {unreadUpdates > 0 && (
                        <span
                          className={`absolute top-1.5 right-1 z-20 flex h-[17px] min-w-[17px] items-center justify-center rounded-full px-1 font-mono text-[10px] font-bold leading-none tabular-nums ${
                            updatesActive
                              ? 'bg-white text-[#09090B] shadow-[0_2px_8px_rgba(255,255,255,0.45)]'
                              : 'bg-white/20 text-white border border-white/30 backdrop-blur-sm'
                          }`}
                        >
                          {unreadUpdates > 99 ? '99+' : unreadUpdates}
                        </span>
                      )}
                    </motion.button>

                    <motion.button
                      type="button"
                      whileTap={simpleMode ? undefined : {scale: 0.88}}
                      transition={SPRING_ICON}
                      onClick={() => handleSelectTab('settings')}
                      aria-label="Settings"
                      aria-current={settingsActive ? 'page' : undefined}
                      className={`relative flex h-[44px] w-[44px] items-center justify-center rounded-full transition-colors ${
                        settingsActive
                          ? 'text-white'
                          : 'text-[#A1A1AA] hover:bg-white/[0.08] hover:text-white'
                      }`}
                    >
                      {!simpleMode && navGlowBurst?.tab === 'settings' && (
                        <span
                          key={navGlowBurst.nonce}
                          aria-hidden="true"
                          className="liquid-nav-glow-burst"
                        />
                      )}
                      {settingsActive && (
                        <motion.span
                          layoutId="top-bar-active-pill"
                          transition={SPRING_NAV}
                          className="liquid-top-pill-glass absolute inset-0 rounded-full"
                        />
                      )}
                      <motion.span
                        animate={
                          simpleMode
                            ? {scale: 1, rotate: 0}
                            : {scale: settingsActive ? 1.08 : 1, rotate: settingsActive ? 60 : 0}
                        }
                        transition={SPRING_ICON}
                        className="relative z-10 inline-flex items-center justify-center"
                      >
                        <SettingsNavIcon
                          active={settingsActive}
                          className={`h-[22px] w-[22px] ${settingsActive ? 'liquid-nav-icon-glow text-white' : ''}`}
                        />
                      </motion.span>
                    </motion.button>
                  </>
                );
              })()}
            </div>
          </div>
        </header>

        {/* Unified Mobile-First Apple-Fluid Main Workspace */}
        <main className="flex-1 w-full pb-36">
          <div className="mx-auto w-full max-w-2xl px-4 pt-3.5 pb-4">
            <AnimatePresence mode="wait" initial={false}>
              <motion.div
                key={activeTab}
                initial={simpleMode ? false : {opacity: 0, y: 6}}
                animate={{opacity: 1, y: 0}}
                exit={simpleMode ? undefined : {opacity: 0, y: -4}}
                transition={{duration: simpleMode ? 0 : 0.16, ease: EASE_FLOW}}
              >
                {activeTab === 'library' && (
                  <LibraryView
                    onSelectSeries={setSelectedSeries}
                    onQuickResume={(item) => void handleQuickResume(item)}
                    onNavigateDiscover={() => handleSelectTab('discover')}
                    onNavigateSources={() => handleSelectTab('sources')}
                    onNavigateDownloads={() => handleSelectTab('downloads')}
                  />
                )}

                {activeTab === 'discover' && (
                  <DiscoverView
                    onSelectSeries={setSelectedSeries}
                    onOpenDownloads={() => handleSelectTab('downloads')}
                    onOpenSources={() => handleSelectTab('sources')}
                    initialSourceId={discoverSourceId}
                  />
                )}

                {activeTab === 'downloads' && (
                  <DownloadsView
                    onOpenOfflineChapter={handleOpenOfflineChapter}
                    onOpenLocalPack={handleOpenLocalPack}
                    onNavigateDiscover={() => handleSelectTab('discover')}
                    onNavigateSources={() => handleSelectTab('sources')}
                  />
                )}

                {activeTab === 'updates' && (
                  <UpdatesView
                    onOpenRelease={(rel) => void handleOpenRelease(rel)}
                    onOpenSources={() => handleSelectTab('sources')}
                  />
                )}

                {activeTab === 'sources' && (
                  <SourcesView
                    onSelectSeries={setSelectedSeries}
                    onBrowseSource={(srcId) => {
                      setDiscoverSourceId(srcId);
                      setActiveTab('discover');
                    }}
                  />
                )}

                {activeTab === 'stats' && (
                  <StatsView
                    onSelectSeries={setSelectedSeries}
                    onQuickResume={(item) => void handleQuickResume(item)}
                    onOpenDownloads={() => setActiveTab('downloads')}
                    onOpenAuth={(forceUsername) => {
                      setIsStartupWelcome(false);
                      setForceUsernameModal(Boolean(forceUsername));
                      setAuthModalOpen(true);
                    }}
                    onOpenShop={(tab) => openShop(tab ?? 'buy')}
                    onOpenSettings={() => handleSelectTab('settings')}
                  />
                )}

                {activeTab === 'settings' && (
                  <SettingsView
                    onOpenAuth={(forceUsername) => {
                      setIsStartupWelcome(false);
                      setForceUsernameModal(Boolean(forceUsername));
                      setAuthModalOpen(true);
                    }}
                    onOpenDownloads={() => handleSelectTab('downloads')}
                  />
                )}
              </motion.div>
            </AnimatePresence>
          </div>
        </main>

        {/* Unified Floating 5-Tab Liquid Glass Capsule Dock (roomy phone touch targets) */}
        <nav
          aria-label="Mobile navigation"
          className="mudai-mobile-nav-shell fixed bottom-0 left-0 right-0 z-30 pointer-events-none px-3 pb-3.5 pb-safe"
        >
          <div className="liquid-glass-lens pointer-events-auto mx-auto w-full max-w-[500px] rounded-[30px] px-2 py-1.5">
            <div className="grid grid-cols-5 h-[62px] items-center gap-0.5">
              {MOBILE_NAV_ITEMS.map((item) => {
                const Icon = item.icon;
                const active = activeTab === item.id;
                const isBursting = navGlowBurst?.tab === item.id;
                const tapNonce = isBursting && navGlowBurst ? navGlowBurst.nonce : active ? 1 : 0;
                const shortLabel = item.id === 'downloads' ? 'Saved' : item.label;
                return (
                  <motion.button
                    key={item.id}
                    type="button"
                    whileTap={simpleMode ? undefined : {scale: 0.9}}
                    transition={SPRING_ICON}
                    onClick={() => handleSelectTab(item.id)}
                    aria-current={active ? 'page' : undefined}
                    className={`relative flex min-h-[54px] flex-col items-center justify-center gap-1 rounded-[24px] transition-colors ${
                      active ? 'text-white' : 'text-[#9CA3AF] hover:text-white'
                    }`}
                  >
                    {!simpleMode && isBursting && navGlowBurst && (
                      <span
                        key={navGlowBurst.nonce}
                        aria-hidden="true"
                        className="liquid-nav-glow-burst"
                      />
                    )}
                    {active && (
                      <motion.span
                        layoutId="mobile-nav-pill"
                        transition={SPRING_NAV}
                        className="liquid-nav-pill-glass absolute inset-0 rounded-[22px]"
                      />
                    )}
                    <motion.span
                      key={simpleMode ? `${item.id}-static` : `${item.id}-${tapNonce}-${active}`}
                      initial={false}
                      animate={
                        simpleMode
                          ? {scale: 1, y: 0}
                          : active
                            ? {scale: [0.84, 1.16, 1.05], y: -1}
                            : {scale: 1, y: 0}
                      }
                      transition={active ? {duration: 0.34, ease: EASE_FLOW} : SPRING_ICON}
                      className="relative z-10 inline-flex items-center justify-center"
                    >
                      <Icon
                        active={active}
                        className={`h-[22px] w-[22px] ${
                          active ? 'liquid-nav-icon-glow text-white' : ''
                        }`}
                      />
                    </motion.span>
                    <span
                      className={`relative z-10 text-[11px] tracking-tight whitespace-nowrap transition-opacity ${
                        active
                          ? 'font-semibold text-white drop-shadow-[0_0_8px_rgba(255,255,255,0.55)]'
                          : 'font-medium opacity-85'
                      }`}
                    >
                      {shortLabel}
                    </span>
                    {item.id === 'downloads' && downloadedCount > 0 && (
                      <span
                        className={`absolute top-1 right-2 z-10 font-mono text-[9.5px] font-bold tabular-nums ${
                          active ? 'text-white' : 'text-[#D4D4D8]'
                        }`}
                      >
                        {downloadedCount}
                      </span>
                    )}
                    {item.id === 'sources' && extensionUpdateCount > 0 && (
                      <span
                        className={`absolute top-1 right-2 z-10 font-mono text-[9.5px] font-bold tabular-nums ${
                          active ? 'text-white' : 'text-[#F4F4F5]'
                        }`}
                      >
                        {extensionUpdateCount}
                      </span>
                    )}
                  </motion.button>
                );
              })}
            </div>
          </div>
        </nav>

        {/* Animated Liquid Glass Series Detail Sheet */}
        <AnimatePresence>
          {selectedSeries && (
            <SeriesDetailModal
              key={selectedSeries.id}
              series={selectedSeries}
              onClose={() => setSelectedSeries(null)}
              onMigratedSeries={(nextSeries) => setSelectedSeries(nextSeries)}
              onOpenReader={(series, chapters, chapterId, initialPage) => {
                handleOpenReader(series, chapters, chapterId, initialPage);
              }}
            />
          )}
        </AnimatePresence>

        {/* Full-Screen Immersive Reader with macOS App Launch & Close Animation */}
        <AnimatePresence>
          {readerSession && (
            <motion.div
              key={`reader-${readerSession.series.id}-${readerSession.chapterId}`}
              {...readerMotion}
              className="fixed inset-0 z-50 overflow-hidden bg-black will-change-transform"
            >
              <ReaderView
                series={readerSession.series}
                chapters={readerSession.chapters}
                initialChapterId={readerSession.chapterId}
                initialPage={readerSession.initialPage}
                onClose={() => setReaderSession(null)}
                onOpenSupport={() => setShopOpen(true)}
              />
            </motion.div>
          )}
        </AnimatePresence>

        {/* About Mudai Modal (App Icon, Description, Dev Info, Links & Version) */}
        <AboutMudaiModal
          open={aboutOpen}
          onClose={() => setAboutOpen(false)}
          onOpenShop={(tab) => openShop(tab ?? 'buy')}
        />

        {/* In-App Shop Modal (Buy Me a Cookie on Ko-fi + Redeem Code) */}
        <ShopModal
          open={shopOpen}
          initialTab={shopInitialTab}
          onClose={() => {
            setShopOpen(false);
            setShopInitialTab('buy');
          }}
          onRequestAuth={() => {
            setForceUsernameModal(false);
            setAuthModalOpen(true);
          }}
        />

        {/* First-Time Smooth Mode vs Liquid Glass Setup Modal */}
        <PerformanceSetupModal
          open={!showSplash && visualModePromptOpen}
          onComplete={(chosenSmooth) => {
            setVisualModePromptOpen(false);
            notify(
              chosenSmooth
                ? 'Smooth Mode active — crisp OLED interface with zero lag.'
                : 'Liquid Glass Mode active — switch anytime in Settings.',
            );
          }}
        />

        {/* Sign-In / Sign-Up on Open & Display Name + @username Onboarding Modal */}
        <AuthAndUsernameModal
          open={authModalOpen}
          forceUsernameMode={forceUsernameModal}
          isStartupWelcome={isStartupWelcome}
          onClose={() => {
            setAuthModalOpen(false);
            setForceUsernameModal(false);
            setIsStartupWelcome(false);
            if (needsUsernameClaim && user) {
              setDismissedUsernamePromptUid(user.uid);
            }
          }}
        />

        {/* Animated Liquid Glass Toast Stack */}
        <div
          aria-live="polite"
          className="fixed bottom-24 inset-x-4 mx-auto max-w-md z-50 flex flex-col gap-2 pointer-events-none"
        >
          <AnimatePresence>
            {toasts.map((toast) => (
              <motion.div
                key={toast.id}
                initial={{opacity: 0, y: 12, scale: 0.96}}
                animate={{opacity: 1, y: 0, scale: 1}}
                exit={{opacity: 0, y: 8, scale: 0.96}}
                transition={{duration: 0.18, ease: EASE_FLOW}}
                className={`pointer-events-auto rounded-2xl border px-4 py-2.5 text-xs font-medium shadow-[0_18px_40px_rgba(0,0,0,0.85)] backdrop-blur-md ${
                  toast.tone === 'error'
                    ? 'border-white/25 bg-[#18181B]/88 text-[#F4F4F5]'
                    : toast.tone === 'success'
                      ? 'border-white/22 bg-[#141417]/84 text-[#F4F4F5]'
                      : 'border-white/14 bg-[#0D0D10]/82 text-[#D4D4D8]'
                }`}
              >
                {toast.message}
              </motion.div>
            ))}
          </AnimatePresence>
        </div>
      </div>
    </MotionConfig>
  );
};

export default function App() {
  return (
    <ErrorBoundary>
      <AppProvider>
        <ReaderShell />
      </AppProvider>
    </ErrorBoundary>
  );
}
