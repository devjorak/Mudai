import React, {useEffect, useMemo, useState} from 'react';
import {AnimatePresence, MotionConfig, motion} from 'motion/react';
import {
  Bell,
  BookMarked,
  Cloud,
  CloudOff,
  Compass,
  Cookie,
  HardDrive,
  Layers,
  MessageCircle,
  Settings,
  User as UserIcon,
} from 'lucide-react';
import {AuthAndUsernameModal} from './components/AuthAndUsernameModal';
import {ErrorBoundary} from './components/ErrorBoundary';
import {AppUpdateBanner, OfflineIndicator, PWAInstallButton} from './components/PWAInstallButton';
import {ReaderChatDrawer} from './components/ReaderChatDrawer';
import {ReaderView} from './components/ReaderView';
import {SeriesDetailModal} from './components/SeriesDetailModal';
import {ShopModal} from './components/ShopModal';
import {SplashScreen} from './components/SplashScreen';
import {AppProvider, useApp} from './context/AppContext';
import {triggerFeedback} from './services/feedbackService';
import type {LocalPackRecord} from './services/offlineStore';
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
        src="/src/assets/images/mudai_logo_1795991004306.jpg"
        alt="Mudai"
        className="h-full w-full object-cover"
      />
    </span>
    {!compact && (
      <span className="truncate text-base font-bold tracking-tight text-[#F5F7FA]">
        Mudai
      </span>
    )}
  </span>
);

const ReaderShell: React.FC = () => {
  const {
    user,
    authReady,
    needsUsernameClaim,
    profile,
    syncStatus,
    library,
    extensions,
    settings,
    updates,
    offlineChapters,
    toasts,
    notify,
  } = useApp();

  const [showSplash, setShowSplash] = useState(false);
  const [activeTab, setActiveTab] = useState<AppTab>('library');
  const [navGlowBurst, setNavGlowBurst] = useState<{tab: AppTab; nonce: number} | null>(null);
  const [discoverSourceId, setDiscoverSourceId] = useState<string>('all');
  const [selectedSeries, setSelectedSeries] = useState<Series | null>(null);
  const [readerSession, setReaderSession] = useState<ActiveReaderSession | null>(null);

  const [chatOpen, setChatOpen] = useState(false);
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

  const unreadUpdates = useMemo(() => updates.filter((u) => !u.seen).length, [updates]);
  const downloadedCount = useMemo(() => Object.keys(offlineChapters).length, [offlineChapters]);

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

  // Global tactile Liquid Glass click sound, haptics, and monochrome click glow on ALL interactive controls
  useEffect(() => {
    const glowTimers = new WeakMap<HTMLElement, number>();

    const onDocumentClick = (e: MouseEvent) => {
      if (!e.isTrusted) return;
      const target = e.target as HTMLElement | null;
      const interactive = target?.closest(
        'button, [role="button"], [role="switch"], a[href]',
      ) as HTMLElement | null;
      if (!interactive) return;
      if ((interactive as HTMLButtonElement).disabled) return;
      if (interactive.getAttribute('aria-disabled') === 'true') return;

      // Trigger crisp monochrome click glow across every clickable element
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

      if (interactive.getAttribute('role') === 'switch') {
        const wasChecked = interactive.getAttribute('aria-checked') === 'true';
        triggerFeedback(wasChecked ? 'toggleOff' : 'toggleOn');
        return;
      }
      triggerFeedback('tap');
    };

    document.addEventListener('click', onDocumentClick, {passive: true});
    return () => document.removeEventListener('click', onDocumentClick);
  }, []);

  // Lightweight zero-rerender Apple 3D Liquid Glass specular & micro-tilt tracker
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const finePointer = window.matchMedia('(hover: hover) and (pointer: fine)');
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
    if (!finePointer.matches || reducedMotion.matches) return;

    let activeEl: HTMLElement | null = null;
    let rafId = 0;
    let lastX = 0;
    let lastY = 0;

    const clearEl = (el: HTMLElement | null) => {
      if (!el) return;
      el.style.setProperty('--g-active', '0');
      el.style.setProperty('--rx', '0deg');
      el.style.setProperty('--ry', '0deg');
    };

    const updateSpecular = () => {
      rafId = 0;
      if (!activeEl) return;
      const rect = activeEl.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      const px = Math.min(rect.width, Math.max(0, lastX - rect.left));
      const py = Math.min(rect.height, Math.max(0, lastY - rect.top));
      const nx = px / rect.width - 0.5;
      const ny = py / rect.height - 0.5;

      activeEl.style.setProperty('--gx', `${Math.round(px)}px`);
      activeEl.style.setProperty('--gy', `${Math.round(py)}px`);
      activeEl.style.setProperty('--g-active', '1');

      if (activeEl.classList.contains('liquid-glass-interactive')) {
        activeEl.style.setProperty('--rx', `${(-ny * 3.8).toFixed(2)}deg`);
        activeEl.style.setProperty('--ry', `${(nx * 3.8).toFixed(2)}deg`);
      }
    };

    const onPointerMove = (e: PointerEvent) => {
      const target = e.target as HTMLElement | null;
      const glass = target?.closest('.liquid-glass-interactive, .liquid-glass') as HTMLElement | null;
      if (glass !== activeEl) {
        clearEl(activeEl);
        activeEl = glass;
      }
      if (!activeEl) return;
      lastX = e.clientX;
      lastY = e.clientY;
      if (!rafId) {
        rafId = requestAnimationFrame(updateSpecular);
      }
    };

    const onPointerLeaveWindow = () => {
      clearEl(activeEl);
      activeEl = null;
    };

    window.addEventListener('pointermove', onPointerMove, {passive: true});
    window.addEventListener('pointerleave', onPointerLeaveWindow, {passive: true});
    return () => {
      if (rafId) cancelAnimationFrame(rafId);
      clearEl(activeEl);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerleave', onPointerLeaveWindow);
    };
  }, []);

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
    <MotionConfig reducedMotion="user">
      <div className="liquid-ambient-canvas min-h-screen text-[#F5F7FA] flex flex-col lg:flex-row">
        {/* Ambient Apple prismatic refractive caustics behind dark glass */}
        <div aria-hidden="true" className="liquid-prism-backdrop">
          <div className="liquid-prism-orb liquid-prism-orb-blue" />
          <div className="liquid-prism-orb liquid-prism-orb-violet" />
          <div className="liquid-prism-orb liquid-prism-orb-warm" />
        </div>
        {showSplash && <SplashScreen onDone={() => setShowSplash(false)} />}
        <AppUpdateBanner />
        <OfflineIndicator onOpenDownloads={() => setActiveTab('downloads')} />

        {/* Desktop Persistent Dark Liquid Glass Left Navigation Rail */}
        <aside className="liquid-glass-bar hidden lg:flex lg:w-60 lg:flex-col lg:fixed lg:inset-y-0 lg:left-0 border-r border-white/10 px-4 py-6 z-30">
          <div className="flex items-center justify-between gap-2 px-2 mb-7">
            <button
              type="button"
              onClick={() => handleSelectTab('library')}
              aria-label="Mudai Home"
              className="flex items-center min-w-0 focus-visible:outline-none"
            >
              <MudaiLogoMark />
            </button>
            <PWAInstallButton compact />
          </div>

          <nav aria-label="Primary navigation" className="flex-1 space-y-1.5">
            {DESKTOP_NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const active = activeTab === item.id;
              const isBursting = navGlowBurst?.tab === item.id;
              const badgeCount =
                item.id === 'updates'
                  ? unreadUpdates
                  : item.id === 'downloads'
                    ? downloadedCount
                    : 0;
              return (
                <motion.button
                  key={item.id}
                  type="button"
                  whileHover={{scale: 1.01}}
                  whileTap={{scale: 0.97}}
                  transition={SPRING_ICON}
                  onClick={() => handleSelectTab(item.id)}
                  className={`group relative overflow-hidden flex min-h-[44px] w-full items-center justify-between rounded-2xl px-3.5 text-sm font-medium transition-colors whitespace-nowrap ${
                    active
                      ? 'text-white'
                      : 'text-[#A1A1AA] hover:bg-white/[0.05] hover:text-[#F4F4F5]'
                  }`}
                >
                  {active && (
                    <motion.span
                      layoutId="desktop-nav-pill"
                      transition={SPRING_NAV}
                      className="liquid-nav-lens inset-0 rounded-2xl"
                    />
                  )}
                  {isBursting && navGlowBurst && (
                    <span
                      key={navGlowBurst.nonce}
                      aria-hidden="true"
                      className="liquid-desktop-nav-shimmer"
                    />
                  )}
                  <span className="relative z-10 flex items-center gap-3">
                    <motion.span
                      animate={{scale: active ? 1.07 : 1}}
                      transition={SPRING_ICON}
                      className="inline-flex items-center justify-center"
                    >
                      <Icon
                        className={`h-[18px] w-[18px] shrink-0 transition-colors ${
                          active
                            ? 'liquid-nav-icon-glow text-white'
                            : 'text-[#A1A1AA] group-hover:text-[#F4F4F5]'
                        }`}
                        strokeWidth={active ? 2.2 : 1.8}
                      />
                    </motion.span>
                    <span className={active ? 'font-semibold tracking-[-0.01em] drop-shadow-[0_0_10px_rgba(255,255,255,0.38)]' : ''}>
                      {item.label}
                    </span>
                  </span>
                  {badgeCount > 0 && (
                    <span
                      className={`relative z-10 font-mono text-xs tabular-nums ${
                        active ? 'text-white/95 font-semibold' : 'text-[#A1A1AA]'
                      }`}
                    >
                      {badgeCount}
                    </span>
                  )}
                </motion.button>
              );
            })}

            {/* Desktop Quick Actions: Reader Chat & Shop */}
            <div className="pt-3 mt-3 border-t border-white/10 space-y-1">
              <motion.button
                type="button"
                whileHover={{scale: 1.01}}
                whileTap={{scale: 0.97}}
                transition={SPRING_ICON}
                onClick={() => setChatOpen(true)}
                className="relative overflow-hidden flex min-h-[42px] w-full items-center justify-between rounded-2xl px-3.5 text-sm font-medium text-[#A1A1AA] hover:bg-white/[0.05] hover:text-[#F4F4F5] transition-colors whitespace-nowrap"
              >
                <span className="flex items-center gap-3">
                  <MessageCircle className="h-[18px] w-[18px] shrink-0" strokeWidth={1.8} />
                  <span>Reader Chat</span>
                </span>
                <span className="font-mono text-[10px] text-[#71717A]">Live</span>
              </motion.button>
              <motion.button
                type="button"
                whileHover={{scale: 1.01}}
                whileTap={{scale: 0.97}}
                transition={SPRING_ICON}
                onClick={() => openShop('buy')}
                className="relative overflow-hidden flex min-h-[42px] w-full items-center justify-between rounded-2xl px-3.5 text-sm font-medium text-amber-200/90 hover:bg-amber-400/10 hover:text-amber-100 transition-colors whitespace-nowrap"
              >
                <span className="flex items-center gap-3">
                  <Cookie className="h-[18px] w-[18px] shrink-0 text-amber-400" strokeWidth={1.9} />
                  <span>Buy Me a Cookie</span>
                </span>
                {(profile.isAdFree || profile.cookieSupporter) && (
                  <span className="font-mono text-[10px] text-amber-300">Cookie</span>
                )}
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
              className="flex min-h-[44px] w-full items-center gap-3 rounded-xl px-2.5 py-2 text-left hover:bg-white/[0.06] transition-colors"
            >
              {user ? (
                <Cloud className="h-4 w-4 shrink-0 text-[#E4E4E7]" />
              ) : (
                <CloudOff className="h-4 w-4 shrink-0 text-[#71717A]" />
              )}
              <div className="min-w-0">
                <p className="truncate text-xs font-medium text-[#F4F4F5]">
                  {profile.displayName || user?.displayName || 'Sign In / Guest'}
                </p>
                <p className="truncate text-[11px] text-[#71717A]">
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

        {/* Mobile Compact Liquid Glass Top Bar (<= 52px) */}
        <header className="liquid-glass-bar lg:hidden sticky top-0 z-30 h-[52px] border-b border-white/10 px-4 flex items-center justify-between gap-2 pt-safe">
          <div className="flex items-center gap-2.5 min-w-0">
            <MudaiLogoMark compact />
            <h1 className="truncate text-base font-semibold text-[#F4F4F5]">
              {activeTab === 'library' ? 'Mudai' : VIEW_TITLES[activeTab]}
            </h1>
          </div>

          <div className="flex items-center gap-0.5 shrink-0">
            <button
              type="button"
              onClick={() => setChatOpen(true)}
              aria-label="Open Reader Chat"
              className="flex min-h-[44px] min-w-[42px] items-center justify-center rounded-xl text-[#A1A1AA] hover:text-white transition-colors"
            >
              <MessageCircle className="h-[19px] w-[19px]" />
            </button>
            <button
              type="button"
              onClick={() => setShopOpen(true)}
              aria-label="Buy Me a Cookie"
              className="flex min-h-[44px] min-w-[40px] items-center justify-center rounded-xl text-amber-400 hover:text-amber-300 transition-colors"
            >
              <Cookie className="h-[19px] w-[19px]" />
            </button>
            <button
              type="button"
              onClick={() => handleSelectTab('updates')}
              aria-label="Release updates"
              className={`relative flex min-h-[44px] min-w-[40px] items-center justify-center rounded-xl transition-all ${
                activeTab === 'updates'
                  ? 'text-white liquid-nav-icon-glow'
                  : 'text-[#A1A1AA] hover:text-white'
              }`}
            >
              {navGlowBurst?.tab === 'updates' && (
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
              className={`relative flex min-h-[44px] min-w-[40px] -mr-2 items-center justify-center rounded-xl transition-all ${
                activeTab === 'settings'
                  ? 'text-white liquid-nav-icon-glow'
                  : 'text-[#A1A1AA] hover:text-white'
              }`}
            >
              {navGlowBurst?.tab === 'settings' && (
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
          <div className="mx-auto w-full max-w-7xl px-4 py-5 sm:px-6 lg:px-10 lg:py-8">
            <div className="hidden lg:flex lg:items-center lg:justify-between mb-7">
              <motion.h1
                key={`title-${activeTab}`}
                initial={{opacity: 0, y: 6, filter: 'blur(4px)'}}
                animate={{opacity: 1, y: 0, filter: 'blur(0px)'}}
                transition={{duration: 0.24, ease: EASE_FLOW}}
                className="text-2xl font-bold tracking-tight text-[#F4F4F5]"
              >
                {VIEW_TITLES[activeTab]}
              </motion.h1>

              <div className="flex items-center gap-2">
                <motion.button
                  type="button"
                  whileHover={{scale: 1.02}}
                  whileTap={{scale: 0.96}}
                  transition={SPRING_ICON}
                  onClick={() => setChatOpen(true)}
                  className="liquid-glass-subtle inline-flex min-h-[38px] items-center gap-2 rounded-2xl px-3.5 text-xs font-semibold text-[#E4E4E7] hover:bg-white/[0.08] transition-colors"
                >
                  <MessageCircle className="h-3.5 w-3.5" />
                  <span>Reader Chat</span>
                </motion.button>
                <motion.button
                  type="button"
                  whileHover={{scale: 1.02}}
                  whileTap={{scale: 0.96}}
                  transition={SPRING_ICON}
                  onClick={() => openShop('buy')}
                  className="liquid-glass-subtle inline-flex min-h-[38px] items-center gap-2 rounded-2xl border-amber-400/25 px-3.5 text-xs font-semibold text-amber-200 hover:bg-amber-400/10 transition-colors"
                >
                  <Cookie className="h-3.5 w-3.5 text-amber-400" />
                  <span>Buy Me a Cookie</span>
                  {(profile.isAdFree || profile.cookieSupporter) && (
                    <span className="font-mono text-[10px] text-amber-300">Cookie</span>
                  )}
                </motion.button>
              </div>
            </div>

            <AnimatePresence mode="wait" initial={false}>
              <motion.div
                key={activeTab}
                initial={{opacity: 0, y: 10, scale: 0.992, filter: 'blur(4px)'}}
                animate={{opacity: 1, y: 0, scale: 1, filter: 'blur(0px)'}}
                exit={{opacity: 0, y: -6, scale: 0.995, filter: 'blur(3px)'}}
                transition={{duration: 0.22, ease: EASE_FLOW}}
              >
                {activeTab === 'library' && (
                  <LibraryView
                    onSelectSeries={setSelectedSeries}
                    onQuickResume={(item) => void handleQuickResume(item)}
                    onNavigateDiscover={() => setActiveTab('discover')}
                    onNavigateDownloads={() => setActiveTab('downloads')}
                  />
                )}

                {activeTab === 'discover' && (
                  <DiscoverView
                    onSelectSeries={setSelectedSeries}
                    onOpenDownloads={() => setActiveTab('downloads')}
                    initialSourceId={discoverSourceId}
                  />
                )}

                {activeTab === 'downloads' && (
                  <DownloadsView
                    onOpenOfflineChapter={handleOpenOfflineChapter}
                    onOpenLocalPack={handleOpenLocalPack}
                    onNavigateDiscover={() => setActiveTab('discover')}
                    onNavigateSources={() => setActiveTab('sources')}
                  />
                )}

                {activeTab === 'updates' && (
                  <UpdatesView onOpenRelease={(rel) => void handleOpenRelease(rel)} />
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

        {/* Mobile Floating Apple iOS 26 Liquid Glass Capsule Dock */}
        <nav
          aria-label="Mobile navigation"
          className="lg:hidden fixed bottom-0 left-0 right-0 z-30 pointer-events-none px-3 pb-2 pb-safe"
        >
          <div className="liquid-glass-lens pointer-events-auto mx-auto max-w-md rounded-[28px] px-1.5 py-1">
            <div className="grid grid-cols-5 h-[56px] items-center">
              {MOBILE_NAV_ITEMS.map((item) => {
                const Icon = item.icon;
                const active = activeTab === item.id;
                const isBursting = navGlowBurst?.tab === item.id;
                return (
                  <motion.button
                    key={item.id}
                    type="button"
                    whileTap={{scale: 0.90}}
                    transition={SPRING_ICON}
                    onClick={() => handleSelectTab(item.id)}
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
                        className="liquid-nav-lens inset-x-1 inset-y-0.5 rounded-[20px]"
                      />
                    )}
                    <motion.span
                      animate={{scale: active ? 1.09 : 1, y: active ? -0.5 : 0}}
                      transition={SPRING_ICON}
                      className="relative z-10 inline-flex items-center justify-center"
                    >
                      <Icon
                        className={`h-[19px] w-[19px] transition-all ${
                          active ? 'liquid-nav-icon-glow text-white' : ''
                        }`}
                        strokeWidth={active ? 2.25 : 1.75}
                      />
                    </motion.span>
                    <span
                      className={`relative z-10 text-[10px] font-medium tracking-tight whitespace-nowrap ${
                        active ? 'font-semibold drop-shadow-[0_0_8px_rgba(255,255,255,0.55)]' : ''
                      }`}
                    >
                      {item.label}
                    </span>
                    {item.id === 'downloads' && downloadedCount > 0 && (
                      <span
                        className={`absolute top-1 right-2 z-10 font-mono text-[9px] font-bold tabular-nums ${
                          active ? 'text-white' : 'text-[#D4D4D8]'
                        }`}
                      >
                        {downloadedCount}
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
              onOpenReader={(series, chapters, chapterId, initialPage) => {
                handleOpenReader(series, chapters, chapterId, initialPage);
              }}
            />
          )}
        </AnimatePresence>

        {/* Full-Screen Immersive Reader */}
        {readerSession && (
          <ReaderView
            series={readerSession.series}
            chapters={readerSession.chapters}
            initialChapterId={readerSession.chapterId}
            initialPage={readerSession.initialPage}
            onClose={() => setReaderSession(null)}
            onOpenSupport={() => setShopOpen(true)}
          />
        )}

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
