import React, {useEffect, useMemo, useRef, useState} from 'react';
import mudaiLogoImg from './assets/images/mudai_logo_1795991004306.jpg';
import {AnimatePresence, MotionConfig, motion} from 'motion/react';
import {
  Bell,
  BookMarked,
  Cloud,
  CloudOff,
  Compass,
  Cookie,
  EyeOff,
  HardDrive,
  Layers,
  MessageCircle,
  Settings,
  User as UserIcon,
} from 'lucide-react';
import {AboutMudaiModal} from './components/AboutMudaiModal';
import {AuthAndUsernameModal} from './components/AuthAndUsernameModal';
import {ErrorBoundary} from './components/ErrorBoundary';
import {AppUpdateBanner, OfflineIndicator, PWAInstallButton} from './components/PWAInstallButton';
import {ReaderChatDrawer} from './components/ReaderChatDrawer';
import {ReaderView} from './components/ReaderView';
import {SeriesDetailModal} from './components/SeriesDetailModal';
import {ShopModal} from './components/ShopModal';
import {SplashScreen} from './components/SplashScreen';
import {AppProvider, useApp} from './context/AppContext';
import {isAndroidStandaloneWebView, useSimpleMode} from './services/appearancePrefs';
import {triggerFeedback} from './services/feedbackService';
import {createMacReaderMotion, recordMacLaunchOrigin} from './services/macMotion';
import type {LocalPackRecord} from './services/offlineStore';
import {getIncognitoMode, setIncognitoMode, subscribeIncognitoMode} from './services/readerEnhancements';
import {dedupeChaptersForReader, resolveAdapter} from './services/sourceRegistry';
import {APP_VERSION} from './services/supportService';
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

const DESKTOP_NAV_ITEMS: Array<{
  id: AppTab;
  label: string;
  icon: React.ComponentType<{className?: string; strokeWidth?: number}>;
}> = [
  {id: 'library', label: 'Library', icon: BookMarked},
  {id: 'discover', label: 'Discover', icon: Compass},
  {id: 'downloads', label: 'Downloads', icon: HardDrive},
  {id: 'updates', label: 'Updates', icon: Bell},
  {id: 'sources', label: 'Sources', icon: Layers},
  {id: 'stats', label: 'Profile', icon: UserIcon},
  {id: 'settings', label: 'Settings', icon: Settings},
];

const MOBILE_NAV_ITEMS: Array<{
  id: AppTab;
  label: string;
  icon: React.ComponentType<{className?: string; strokeWidth?: number}>;
}> = [
  {id: 'library', label: 'Library', icon: BookMarked},
  {id: 'discover', label: 'Discover', icon: Compass},
  {id: 'downloads', label: 'Downloads', icon: HardDrive},
  {id: 'sources', label: 'Sources', icon: Layers},
  {id: 'stats', label: 'Profile', icon: UserIcon},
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
    <span className="h-8 w-8 shrink-0 overflow-hidden rounded-xl bg-[#F7F6F2] ring-1 ring-white/20 shadow-[0_6px_16px_rgba(0,0,0,0.5)]">
      <img
        src={mudaiLogoImg}
        alt="Mudai"
        className="h-full w-full object-cover"
      />
    </span>
    {!compact && (
      <span className="truncate text-base font-bold tracking-tight liquid-text-shimmer-silver">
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
    profile,
    syncStatus,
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

  const [chatOpen, setChatOpen] = useState(false);
  const [aboutOpen, setAboutOpen] = useState(false);
  const [shopOpen, setShopOpen] = useState(false);
  const [shopInitialTab, setShopInitialTab] = useState<'buy' | 'redeem'>('buy');
  const openShop = (tab: 'buy' | 'redeem' = 'buy') => {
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
      } else if (chatOpen) {
        setChatOpen(false);
      } else if (authModalOpen && !forceUsernameModal) {
        setAuthModalOpen(false);
        setIsStartupWelcome(false);
      } else if (selectedSeries) {
        setSelectedSeries(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [readerSession, aboutOpen, shopOpen, chatOpen, authModalOpen, forceUsernameModal, selectedSeries]);

  // Show Sign Up / Sign In modal right when opening Mudai if not signed in yet
  useEffect(() => {
    if (showSplash || !authReady || startupAuthHandled) return;
    setStartupAuthHandled(true);
    if (!user) {
      setIsStartupWelcome(true);
      setForceUsernameModal(false);
      setAuthModalOpen(true);
    }
  }, [showSplash, authReady, user, startupAuthHandled]);

  // Direct newly signed-in users (Google, Apple, Email, Guest) straight to Display Name + @username setup
  useEffect(() => {
    if (needsUsernameClaim && user && dismissedUsernamePromptUid !== user.uid) {
      setForceUsernameModal(true);
      setAuthModalOpen(true);
    }
  }, [needsUsernameClaim, user, dismissedUsernamePromptUid]);

  // Auto-hide scrollbars globally: only reveal the frosted scrollbar thumb while actively scrolling
  useEffect(() => {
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
  }, []);

  const handleSelectTab = (tab: AppTab) => {
    triggerFeedback('nav');
    setActiveTab(tab);
    setNavGlowBurst({tab, nonce: Date.now()});
  };

  // Global tactile Liquid Glass click sound, haptics, touch-hover glow, macOS launch origin & feathered click bloom
  useEffect(() => {
    const glowTimers = new WeakMap<HTMLElement, number>();
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
    let activeTouchHover: HTMLElement | null = null;
    let touchHoverTimer = 0;

    const clearTouchHover = () => {
      if (touchHoverTimer) {
        window.clearTimeout(touchHoverTimer);
        touchHoverTimer = 0;
      }
      if (activeTouchHover) {
        activeTouchHover.removeAttribute('data-liquid-touch-hover');
        activeTouchHover = null;
      }
    };

    const onDocumentPointerDown = (e: PointerEvent) => {
      if (!e.isTrusted) return;
      const target = e.target as HTMLElement | null;
      recordMacLaunchOrigin(e.clientX, e.clientY, target);

      // On touch/pen pointers, resting or lightly tapping a card triggers its 3s hover glow until clicked
      if (e.pointerType !== 'mouse') {
        const hoverGroup = target?.closest('.liquid-hover-group') as HTMLElement | null;
        if (hoverGroup !== activeTouchHover) {
          clearTouchHover();
        }
        if (hoverGroup) {
          activeTouchHover = hoverGroup;
          hoverGroup.setAttribute('data-liquid-touch-hover', 'true');
          touchHoverTimer = window.setTimeout(() => {
            clearTouchHover();
          }, 9000);
        }
      }
    };

    const onDocumentClick = (e: MouseEvent) => {
      if (!e.isTrusted) return;
      const target = e.target as HTMLElement | null;
      recordMacLaunchOrigin(e.clientX, e.clientY, target);
      clearTouchHover();

      const interactive = target?.closest(
        'button, [role="button"], [role="switch"], a[href]',
      ) as HTMLElement | null;
      if (!interactive) return;
      if ((interactive as HTMLButtonElement).disabled) return;
      if (interactive.getAttribute('aria-disabled') === 'true') return;

      // Skip DOM click glow & feathered blur bloom when Simple Mode or Android/touch mode is active
      if (!simpleMode && !isAndroidNative) {
        const prevTimer = glowTimers.get(interactive);
        if (prevTimer) window.clearTimeout(prevTimer);
        interactive.removeAttribute('data-liquid-click-glow');
        void interactive.offsetWidth;
        interactive.setAttribute('data-liquid-click-glow', 'true');
        const timerId = window.setTimeout(() => {
          interactive.removeAttribute('data-liquid-click-glow');
          glowTimers.delete(interactive);
        }, 460);
        glowTimers.set(interactive, timerId);

        if (!reducedMotion.matches && (e.clientX !== 0 || e.clientY !== 0)) {
          const bloom = document.createElement('span');
          bloom.className = 'liquid-click-bloom';
          bloom.setAttribute('aria-hidden', 'true');
          bloom.style.left = `${e.clientX}px`;
          bloom.style.top = `${e.clientY}px`;
          document.body.appendChild(bloom);
          window.setTimeout(() => {
            bloom.remove();
          }, 540);
        }
      }

      if (interactive.getAttribute('role') === 'switch') {
        const wasChecked = interactive.getAttribute('aria-checked') === 'true';
        triggerFeedback(wasChecked ? 'toggleOff' : 'toggleOn');
        return;
      }
      triggerFeedback('tap');
    };

    document.addEventListener('pointerdown', onDocumentPointerDown, {passive: true, capture: true});
    document.addEventListener('click', onDocumentClick, {passive: true});
    return () => {
      clearTouchHover();
      document.removeEventListener('pointerdown', onDocumentPointerDown, {capture: true});
      document.removeEventListener('click', onDocumentClick);
    };
  }, [simpleMode, isAndroidNative]);

  // Zero-rerender 3D Apple Liquid Glass perspective tilt, depth-shadow shift, specular rim & backdrop parallax
  useEffect(() => {
    if (typeof window === 'undefined' || simpleMode || isAndroidNative) return;
    const finePointer = window.matchMedia('(hover: hover) and (pointer: fine)');
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
    if (!finePointer.matches || reducedMotion.matches) return;

    let activeEl: HTMLElement | null = null;
    let activeBtn: HTMLElement | null = null;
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
      el.style.setProperty('--sx', '0px');
      el.style.setProperty('--sy', '0px');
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

      // Subtle global caustic depth parallax behind all glass layers
      const backdrop = document.querySelector('.liquid-prism-backdrop') as HTMLElement | null;
      if (backdrop && window.innerWidth > 0 && window.innerHeight > 0) {
        const vx = lastX / window.innerWidth - 0.5;
        const vy = lastY / window.innerHeight - 0.5;
        backdrop.style.transform = `translate3d(${(-vx * 22).toFixed(1)}px, ${(-vy * 18).toFixed(1)}px, 0)`;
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
            activeEl.style.setProperty('--tx', `${(nx * 4).toFixed(2)}px`);
            activeEl.style.setProperty('--ty', `${(ny * 4).toFixed(2)}px`);
            activeEl.style.setProperty('--sx', `${(-nx * 18).toFixed(1)}px`);
            activeEl.style.setProperty('--sy', `${(-ny * 14).toFixed(1)}px`);
          } else if (!isFlatSearch) {
            activeEl.style.setProperty('--rx', `${(-ny * 2.2).toFixed(2)}deg`);
            activeEl.style.setProperty('--ry', `${(nx * 2.2).toFixed(2)}deg`);
            activeEl.style.setProperty('--sx', `${(-nx * 10).toFixed(1)}px`);
            activeEl.style.setProperty('--sy', `${(-ny * 8).toFixed(1)}px`);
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
            activeBtn.style.setProperty('--bx', `${(nx * 3.2).toFixed(2)}px`);
            activeBtn.style.setProperty('--by', `${(ny * 2.4).toFixed(2)}px`);
            activeBtn.style.setProperty('--brx', `${(-ny * 5.2).toFixed(2)}deg`);
            activeBtn.style.setProperty('--bry', `${(nx * 5.2).toFixed(2)}deg`);
          }
        }
      }
    };

    const onPointerMove = (e: PointerEvent) => {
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
      const backdrop = document.querySelector('.liquid-prism-backdrop') as HTMLElement | null;
      if (backdrop) {
        backdrop.style.transform = 'translate3d(0, 0, 0)';
      }
    };

    window.addEventListener('pointermove', onPointerMove, {passive: true});
    document.addEventListener('pointerover', onPointerOver, {passive: true});
    window.addEventListener('pointerleave', onPointerLeaveWindow, {passive: true});
    return () => {
      if (rafId) cancelAnimationFrame(rafId);
      clearEl(activeEl);
      window.removeEventListener('pointermove', onPointerMove);
      document.removeEventListener('pointerover', onPointerOver);
      window.removeEventListener('pointerleave', onPointerLeaveWindow);
    };
  }, [simpleMode, isAndroidNative]);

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
    <MotionConfig reducedMotion={simpleMode || isAndroidNative ? 'always' : 'user'}>
      <div className="liquid-ambient-canvas min-h-screen text-[#F5F7FA] flex flex-col lg:flex-row">
        {/* Ambient refractive backdrop (omitted completely in Simple Mode) */}
        {!simpleMode && (
          <div aria-hidden="true" className="liquid-prism-backdrop">
            {!isAndroidNative && (
              <>
                <div className="liquid-prism-orb liquid-prism-orb-blue" />
                <div className="liquid-prism-orb liquid-prism-orb-violet" />
                <div className="liquid-prism-orb liquid-prism-orb-warm" />
              </>
            )}
          </div>
        )}
        {showSplash && <SplashScreen onDone={() => setShowSplash(false)} />}
        <AppUpdateBanner />
        <OfflineIndicator onOpenDownloads={() => setActiveTab('downloads')} />

        {/* Desktop Persistent Dark Liquid Glass Left Navigation Rail */}
        <aside className="liquid-glass-bar hidden lg:flex lg:w-60 lg:flex-col lg:fixed lg:inset-y-0 lg:left-0 border-r border-white/10 px-4 py-6 z-30">
          <div className="flex items-center justify-between gap-2 px-2 mb-7">
            <button
              type="button"
              onClick={() => setAboutOpen(true)}
              aria-label="About Mudai"
              title="About Mudai"
              className="flex items-center min-w-0 rounded-xl hover:opacity-95 active:scale-[0.97] transition-all focus-visible:outline-none"
            >
              <MudaiLogoMark />
            </button>
            <PWAInstallButton compact />
          </div>

          <nav aria-label="Primary navigation" className="flex-1 space-y-1.5">
            {DESKTOP_NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const active = activeTab === item.id;
              const badgeCount =
                item.id === 'updates'
                  ? unreadUpdates
                  : item.id === 'downloads'
                    ? downloadedCount
                    : item.id === 'sources'
                      ? extensionUpdateCount
                      : 0;
              return (
                <React.Fragment key={item.id}>
                  <motion.button
                    type="button"
                    whileTap={{scale: 0.97}}
                    transition={SPRING_ICON}
                    onClick={() => handleSelectTab(item.id)}
                    className={`liquid-nav-btn group relative flex min-h-[44px] w-full items-center justify-between rounded-2xl px-3.5 text-sm font-medium transition-colors whitespace-nowrap ${
                      active && !chatOpen
                        ? 'text-white'
                        : 'text-[#A1A1AA] hover:text-[#F4F4F5]'
                    }`}
                  >
                    {active && !chatOpen && (
                      <motion.span
                        layoutId="desktop-nav-pill"
                        transition={SPRING_NAV}
                        className="liquid-nav-lens inset-0 rounded-2xl"
                      />
                    )}
                    <span className="relative z-10 flex items-center gap-3">
                      <motion.span
                        animate={{scale: active && !chatOpen ? 1.08 : 1}}
                        whileHover={{scale: 1.16, y: -1}}
                        transition={SPRING_ICON}
                        className="inline-flex items-center justify-center"
                      >
                        <Icon
                          className={`h-[18px] w-[18px] shrink-0 transition-colors ${
                            active && !chatOpen
                              ? 'liquid-nav-icon-glow text-white'
                              : 'text-[#A1A1AA] group-hover:text-white'
                          }`}
                          strokeWidth={active && !chatOpen ? 2.2 : 1.8}
                        />
                      </motion.span>
                      <span
                        className={`liquid-hover-glow ${
                          active && !chatOpen
                            ? 'font-semibold tracking-[-0.01em] drop-shadow-[0_0_12px_rgba(255,255,255,0.48)]'
                            : ''
                        }`}
                      >
                        {item.label}
                      </span>
                    </span>
                    {badgeCount > 0 && (
                      <span
                        className={`relative z-10 font-mono text-xs tabular-nums ${
                          active && !chatOpen ? 'text-white/95 font-semibold' : 'text-[#A1A1AA]'
                        }`}
                      >
                        {badgeCount}
                      </span>
                    )}
                  </motion.button>

                  {/* Reader Chat sits right beside Profile in the main navigation rail */}
                  {item.id === 'stats' && (
                    <motion.button
                      type="button"
                      whileTap={{scale: 0.97}}
                      transition={SPRING_ICON}
                      onClick={() => {
                        triggerFeedback('nav');
                        setChatOpen(true);
                      }}
                      className={`liquid-nav-btn group relative flex min-h-[44px] w-full items-center justify-between rounded-2xl px-3.5 text-sm font-medium transition-colors whitespace-nowrap ${
                        chatOpen ? 'text-white' : 'text-[#A1A1AA] hover:text-[#F4F4F5]'
                      }`}
                    >
                      {chatOpen && (
                        <motion.span
                          layoutId="desktop-nav-pill"
                          transition={SPRING_NAV}
                          className="liquid-nav-lens inset-0 rounded-2xl"
                        />
                      )}
                      <span className="relative z-10 flex items-center gap-3">
                        <motion.span
                          animate={{scale: chatOpen ? 1.08 : 1}}
                          whileHover={{scale: 1.16, y: -1}}
                          transition={SPRING_ICON}
                          className="inline-flex items-center justify-center"
                        >
                          <MessageCircle
                            className={`h-[18px] w-[18px] shrink-0 transition-colors ${
                              chatOpen
                                ? 'liquid-nav-icon-glow text-white'
                                : 'text-[#A1A1AA] group-hover:text-white'
                            }`}
                            strokeWidth={chatOpen ? 2.2 : 1.8}
                          />
                        </motion.span>
                        <span
                          className={`liquid-hover-glow ${
                            chatOpen
                              ? 'font-semibold tracking-[-0.01em] drop-shadow-[0_0_12px_rgba(255,255,255,0.48)]'
                              : ''
                          }`}
                        >
                          Reader Chat
                        </span>
                      </span>
                      <span className="relative z-10 font-mono text-[10px] font-semibold liquid-text-shimmer-silver-soft">
                        Live
                      </span>
                    </motion.button>
                  )}
                </React.Fragment>
              );
            })}

            {/* Desktop Supporter Section (Golden Cookie kept standalone) */}
            <div className="pt-3 mt-3 border-t border-white/10 space-y-1">
              <motion.button
                type="button"
                whileTap={{scale: 0.97}}
                transition={SPRING_ICON}
                onClick={() => openShop('buy')}
                className="liquid-nav-btn relative flex min-h-[42px] w-full items-center justify-between rounded-2xl px-3.5 text-sm font-semibold transition-colors whitespace-nowrap"
              >
                <span className="relative z-10 flex items-center gap-3">
                  <Cookie
                    className="h-[18px] w-[18px] shrink-0 text-amber-400 liquid-icon-glow-gold"
                    strokeWidth={1.9}
                  />
                  <span className="liquid-text-shimmer-gold">
                    {profile.isAdFree || profile.cookieSupporter
                      ? 'Cookie Supporter'
                      : 'Buy Me a Cookie'}
                  </span>
                </span>
              </motion.button>
            </div>
          </nav>

          {/* Bottom Cloud Sync / Profile Shortcut */}
          <div className="border-t border-white/10 pt-4 mt-4">
            <button
              type="button"
              onClick={() => {
                if (!user) {
                  setForceUsernameModal(false);
                  setAuthModalOpen(true);
                } else {
                  handleSelectTab('stats');
                }
              }}
              className="liquid-nav-btn flex min-h-[44px] w-full items-center gap-3 rounded-xl px-2.5 py-2 text-left transition-colors"
            >
              {user ? (
                <Cloud className="relative z-10 h-4 w-4 shrink-0 text-[#E4E4E7]" />
              ) : (
                <CloudOff className="relative z-10 h-4 w-4 shrink-0 text-[#71717A]" />
              )}
              <div className="relative z-10 min-w-0">
                <p className="liquid-hover-glow truncate text-xs font-semibold text-[#F5F7FA]">
                  {profile.displayName || user?.displayName || 'Sign In / Guest'}
                </p>
                <p
                  className={`truncate text-[11px] font-medium ${
                    profile.username ? 'liquid-text-shimmer-silver-soft' : 'text-[#71717A]'
                  }`}
                >
                  {profile.username
                    ? `@${profile.username}`
                    : user
                      ? syncStatus === 'synced'
                        ? 'Claim @username'
                        : 'Syncing...'
                      : 'Email, Guest, Google, Apple'}
                </p>
              </div>
            </button>
            <p className="mt-2 px-2.5 font-mono text-[10px] text-[#52525B] select-none">
              Version {APP_VERSION}
            </p>
          </div>
        </aside>

        {/* Mobile Top Bar (Clean native Android Material TopAppBar on APK, Liquid Glass on web) */}
        <header
          className={`lg:hidden sticky top-0 z-30 border-b px-4 flex items-center justify-between gap-2 pt-safe ${
            isAndroidNative
              ? 'h-[56px] bg-[#06070A] border-white/[0.07]'
              : 'liquid-glass-bar h-[52px] border-white/10'
          }`}
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              onClick={() => setAboutOpen(true)}
              aria-label="About Mudai"
              className="inline-flex items-center rounded-xl active:opacity-80 focus-visible:outline-none"
            >
              <MudaiLogoMark compact />
            </button>
            <h1
              className={`truncate font-bold tracking-tight ${
                isAndroidNative
                  ? 'text-[17px] text-[#F5F7FA]'
                  : 'text-base liquid-text-shimmer-silver'
              }`}
            >
              {activeTab === 'library' ? 'Mudai' : VIEW_TITLES[activeTab]}
            </h1>
          </div>

          <div className="flex items-center gap-0.5 shrink-0">
            <button
              type="button"
              onClick={() => setShopOpen(true)}
              aria-label="Buy Me a Cookie"
              className="flex min-h-[44px] min-w-[40px] items-center justify-center rounded-xl text-amber-400 active:opacity-75"
            >
              <Cookie className={`h-[19px] w-[19px] ${isAndroidNative ? '' : 'liquid-icon-glow-gold'}`} />
            </button>
            <button
              type="button"
              onClick={() => handleSelectTab('updates')}
              aria-label="Release updates"
              className={`relative flex min-h-[44px] min-w-[40px] items-center justify-center rounded-xl ${
                activeTab === 'updates'
                  ? 'text-white'
                  : 'text-[#9CA3AF]'
              }`}
            >
              {!isAndroidNative && navGlowBurst?.tab === 'updates' && (
                <span
                  key={navGlowBurst.nonce}
                  aria-hidden="true"
                  className="liquid-nav-glow-burst"
                />
              )}
              <Bell className="relative z-10 h-[19px] w-[19px]" />
              {unreadUpdates > 0 && (
                <span className="absolute top-2 right-1.5 z-10 font-mono text-[9px] font-bold text-[#E4E4E7] tabular-nums">
                  {unreadUpdates}
                </span>
              )}
            </button>
            <button
              type="button"
              onClick={() => handleSelectTab('settings')}
              aria-label="Settings"
              className={`relative flex min-h-[44px] min-w-[40px] -mr-2 items-center justify-center rounded-xl ${
                activeTab === 'settings'
                  ? 'text-white'
                  : 'text-[#9CA3AF]'
              }`}
            >
              {!isAndroidNative && navGlowBurst?.tab === 'settings' && (
                <span
                  key={navGlowBurst.nonce}
                  aria-hidden="true"
                  className="liquid-nav-glow-burst"
                />
              )}
              <Settings className="relative z-10 h-[19px] w-[19px]" />
            </button>
          </div>
        </header>

        {/* Main Content Workspace with Connected Flow Transitions */}
        <main className="flex-1 lg:pl-60 pb-24 lg:pb-12">
          <div className={`mx-auto w-full max-w-7xl px-4 sm:px-6 lg:px-10 lg:py-8 ${isAndroidNative ? 'py-4' : 'py-5'}`}>
            <div className="hidden lg:flex lg:items-center lg:justify-between mb-7">
              <motion.h1
                key={`title-${activeTab}`}
                initial={simpleMode ? false : {opacity: 0, y: 4}}
                animate={{opacity: 1, y: 0}}
                transition={{duration: simpleMode ? 0 : 0.16, ease: EASE_FLOW}}
                className="text-2xl font-bold tracking-tight liquid-text-shimmer-silver"
              >
                {VIEW_TITLES[activeTab]}
              </motion.h1>

              <div className="flex items-center gap-2">
                {incognitoActive && (
                  <button
                    type="button"
                    onClick={() => {
                      setIncognitoMode(false);
                      notify('Incognito Mode turned off.');
                    }}
                    title="Incognito active — click to turn off"
                    className="liquid-glass-subtle inline-flex min-h-[38px] items-center gap-1.5 rounded-2xl border border-white/25 px-3 text-xs font-semibold text-[#F4F4F5] hover:bg-white/12 transition-colors"
                  >
                    <EyeOff className="h-3.5 w-3.5" />
                    <span>Incognito</span>
                  </button>
                )}
                <motion.button
                  type="button"
                  whileHover={simpleMode ? undefined : {scale: 1.02}}
                  whileTap={simpleMode ? undefined : {scale: 0.96}}
                  transition={SPRING_ICON}
                  onClick={() => openShop('buy')}
                  className="liquid-glass-subtle inline-flex min-h-[38px] items-center gap-2 rounded-2xl border-amber-400/25 px-3.5 text-xs font-semibold hover:bg-amber-400/10 transition-colors"
                >
                  <Cookie className="h-3.5 w-3.5 text-amber-400 liquid-icon-glow-gold" />
                  <span className="liquid-text-shimmer-gold">
                    {profile.isAdFree || profile.cookieSupporter
                      ? 'Cookie Supporter'
                      : 'Buy Me a Cookie'}
                  </span>
                </motion.button>
              </div>
            </div>

            <AnimatePresence mode="wait" initial={false}>
              <motion.div
                key={activeTab}
                initial={simpleMode || isAndroidNative ? false : {opacity: 0, y: 6}}
                animate={{opacity: 1, y: 0}}
                exit={simpleMode || isAndroidNative ? undefined : {opacity: 0, y: -4}}
                transition={{duration: simpleMode || isAndroidNative ? 0 : 0.16, ease: EASE_FLOW}}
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
                    onOpenChat={() => setChatOpen(true)}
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

        {/* Mobile Bottom Navigation — Flush Native Material 3 / Mihon bar on Android APK, Capsule Dock on web */}
        {isAndroidNative ? (
          <nav
            aria-label="Mobile navigation"
            className="lg:hidden fixed bottom-0 left-0 right-0 z-30 bg-[#0A0B0F] border-t border-white/[0.08] pb-safe"
          >
            <div className="grid grid-cols-6 h-[62px] items-center px-1">
              {MOBILE_NAV_ITEMS.map((item) => {
                const Icon = item.icon;
                const active = activeTab === item.id && !chatOpen;
                const shortLabel = item.id === 'downloads' ? 'Saved' : item.label;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setChatOpen(false);
                      handleSelectTab(item.id);
                    }}
                    className={`relative flex h-full flex-col items-center justify-center gap-1 select-none active:opacity-75 ${
                      active ? 'text-white' : 'text-[#8E929C]'
                    }`}
                  >
                    <span
                      className={`inline-flex items-center justify-center rounded-full px-3.5 py-1 ${
                        active ? 'bg-white/[0.15]' : 'bg-transparent'
                      }`}
                    >
                      <Icon className="h-[18px] w-[18px]" strokeWidth={active ? 2.25 : 1.8} />
                    </span>
                    <span
                      className={`text-[10px] leading-none tracking-tight whitespace-nowrap ${
                        active ? 'font-semibold text-white' : 'font-medium text-[#8E929C]'
                      }`}
                    >
                      {shortLabel}
                    </span>
                    {item.id === 'downloads' && downloadedCount > 0 && (
                      <span className="absolute top-1.5 right-2 font-mono text-[9px] font-bold tabular-nums text-[#E4E4E7]">
                        {downloadedCount}
                      </span>
                    )}
                    {item.id === 'sources' && extensionUpdateCount > 0 && (
                      <span className="absolute top-1.5 right-2 font-mono text-[9px] font-bold tabular-nums text-white">
                        {extensionUpdateCount}
                      </span>
                    )}
                  </button>
                );
              })}

              <button
                type="button"
                onClick={() => {
                  triggerFeedback('nav');
                  setChatOpen(true);
                }}
                aria-label="Open Reader Chat"
                className={`relative flex h-full flex-col items-center justify-center gap-1 select-none active:opacity-75 ${
                  chatOpen ? 'text-white' : 'text-[#8E929C]'
                }`}
              >
                <span
                  className={`inline-flex items-center justify-center rounded-full px-3.5 py-1 ${
                    chatOpen ? 'bg-white/[0.15]' : 'bg-transparent'
                  }`}
                >
                  <MessageCircle className="h-[18px] w-[18px]" strokeWidth={chatOpen ? 2.25 : 1.8} />
                </span>
                <span
                  className={`text-[10px] leading-none tracking-tight whitespace-nowrap ${
                    chatOpen ? 'font-semibold text-white' : 'font-medium text-[#8E929C]'
                  }`}
                >
                  Chat
                </span>
              </button>
            </div>
          </nav>
        ) : (
          <nav
            aria-label="Mobile navigation"
            className="lg:hidden fixed bottom-0 left-0 right-0 z-30 pointer-events-none px-2.5 pb-2 pb-safe"
          >
            <div className="liquid-glass-lens pointer-events-auto mx-auto max-w-md rounded-[28px] px-1 py-1">
              <div className="grid grid-cols-6 h-[56px] items-center">
                {MOBILE_NAV_ITEMS.map((item) => {
                  const Icon = item.icon;
                  const active = activeTab === item.id && !chatOpen;
                  const isBursting = navGlowBurst?.tab === item.id;
                  const shortLabel = item.id === 'downloads' ? 'Saved' : item.label;
                  return (
                    <motion.button
                      key={item.id}
                      type="button"
                      whileTap={{scale: 0.9}}
                      transition={SPRING_ICON}
                      onClick={() => {
                        setChatOpen(false);
                        handleSelectTab(item.id);
                      }}
                      className={`relative flex min-h-[48px] flex-col items-center justify-center gap-0.5 rounded-[22px] transition-colors ${
                        active ? 'text-white' : 'text-[#94A3B8] hover:text-white'
                      }`}
                    >
                      {isBursting && navGlowBurst && (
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
                          className="liquid-nav-lens-center inset-0 rounded-[20px]"
                        />
                      )}
                      <motion.span
                        animate={{scale: active ? 1.09 : 1, y: active ? -0.5 : 0}}
                        transition={SPRING_ICON}
                        className="relative z-10 inline-flex items-center justify-center"
                      >
                        <Icon
                          className={`h-[18px] w-[18px] transition-all ${
                            active ? 'liquid-nav-icon-glow text-white' : ''
                          }`}
                          strokeWidth={active ? 2.25 : 1.75}
                        />
                      </motion.span>
                      <span
                        className={`relative z-10 text-[9.5px] font-medium tracking-tight whitespace-nowrap ${
                          active ? 'font-semibold drop-shadow-[0_0_8px_rgba(255,255,255,0.55)]' : ''
                        }`}
                      >
                        {shortLabel}
                      </span>
                      {item.id === 'downloads' && downloadedCount > 0 && (
                        <span
                          className={`absolute top-1 right-1.5 z-10 font-mono text-[8.5px] font-bold tabular-nums ${
                            active ? 'text-white' : 'text-[#D4D4D8]'
                          }`}
                        >
                          {downloadedCount}
                        </span>
                      )}
                      {item.id === 'sources' && extensionUpdateCount > 0 && (
                        <span
                          className={`absolute top-1 right-1.5 z-10 font-mono text-[8.5px] font-bold tabular-nums ${
                            active ? 'text-white' : 'text-[#F4F4F5]'
                          }`}
                        >
                          {extensionUpdateCount}
                        </span>
                      )}
                    </motion.button>
                  );
                })}

                {/* Chat button right beside Profile in the mobile bottom dock */}
                <motion.button
                  type="button"
                  whileTap={{scale: 0.9}}
                  transition={SPRING_ICON}
                  onClick={() => {
                    triggerFeedback('nav');
                    setChatOpen(true);
                  }}
                  aria-label="Open Reader Chat"
                  className={`relative flex min-h-[48px] flex-col items-center justify-center gap-0.5 rounded-[22px] transition-colors ${
                    chatOpen ? 'text-white' : 'text-[#94A3B8] hover:text-white'
                  }`}
                >
                  {chatOpen && (
                    <motion.span
                      layoutId="mobile-nav-pill"
                      transition={SPRING_NAV}
                      className="liquid-nav-lens-center inset-0 rounded-[20px]"
                    />
                  )}
                  <motion.span
                    animate={{scale: chatOpen ? 1.09 : 1, y: chatOpen ? -0.5 : 0}}
                    transition={SPRING_ICON}
                    className="relative z-10 inline-flex items-center justify-center"
                  >
                    <MessageCircle
                      className={`h-[18px] w-[18px] transition-all ${
                        chatOpen ? 'liquid-nav-icon-glow text-white' : ''
                      }`}
                      strokeWidth={chatOpen ? 2.25 : 1.75}
                    />
                  </motion.span>
                  <span
                    className={`relative z-10 text-[9.5px] font-medium tracking-tight whitespace-nowrap ${
                      chatOpen ? 'font-semibold drop-shadow-[0_0_8px_rgba(255,255,255,0.55)]' : ''
                    }`}
                  >
                    Chat
                  </span>
                </motion.button>
              </div>
            </div>
          </nav>
        )}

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

        {/* Collapsible Reader Chat Drawer (Global Chat + 1-on-1 DMs) */}
        <ReaderChatDrawer
          open={chatOpen}
          onClose={() => setChatOpen(false)}
          onRequestAuth={(forceUsername) => {
            setChatOpen(false);
            setForceUsernameModal(Boolean(forceUsername));
            setAuthModalOpen(true);
          }}
        />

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
          className="fixed bottom-20 lg:bottom-6 right-4 left-4 sm:left-auto z-50 flex flex-col gap-2 pointer-events-none"
        >
          <AnimatePresence>
            {toasts.map((toast) => (
              <motion.div
                key={toast.id}
                initial={{opacity: 0, y: 12, scale: 0.96}}
                animate={{opacity: 1, y: 0, scale: 1}}
                exit={{opacity: 0, y: 8, scale: 0.96}}
                transition={{duration: 0.18, ease: EASE_FLOW}}
                className={`pointer-events-auto rounded-2xl border px-4 py-2.5 text-xs font-medium shadow-[0_18px_40px_rgba(0,0,0,0.85)] backdrop-blur-2xl ${
                  toast.tone === 'error'
                    ? 'border-white/25 bg-[#18181B]/80 text-[#F4F4F5]'
                    : toast.tone === 'success'
                      ? 'border-white/22 bg-[#141417]/75 text-[#F4F4F5]'
                      : 'border-white/14 bg-[#0D0D10]/72 text-[#D4D4D8]'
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
