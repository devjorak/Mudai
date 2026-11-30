import React, {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {AnimatePresence, motion} from 'motion/react';
import {
  ArrowLeft,
  ArrowUpDown,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  HardDrive,
  Heart,
  HelpCircle,
  List,
  Maximize2,
  Minimize2,
  Moon,
  Pause,
  Play,
  RotateCcw,
  SlidersHorizontal,
  Vibrate,
  Volume2,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import {useApp} from '../context/AppContext';
import {triggerFeedback, useFeedbackPrefs} from '../services/feedbackService';
import {getOfflineChapterPages} from '../services/offlineStore';
import {getDisplayTitle, resolveAdapter} from '../services/sourceRegistry';
import {
  canShowChapterSupportAd,
  GUEST_MAX_DAILY_ADS,
  recordDailyAdView,
  SIGNED_IN_MAX_DAILY_ADS,
} from '../services/supportService';
import type {Chapter, ReadingMode, Series, ZoomFit} from '../types/reader';

interface ReaderViewProps {
  series: Series;
  chapters: Chapter[];
  initialChapterId: string;
  initialPage?: number;
  onClose: () => void;
  onOpenSupport?: () => void;
}

type AutoScrollSpeed = 0 | 1 | 2 | 3;

const READER_PREFS_KEY = 'mudai_reader_comfort_v1';
const GUIDE_SEEN_KEY = 'mudai_reader_guide_seen_v1';

type GuideGroup = 'rtl' | 'ltr' | 'strip';

function getGuideGroup(mode: ReadingMode): GuideGroup {
  if (mode === 'rtl') return 'rtl';
  if (mode === 'ltr') return 'ltr';
  return 'strip';
}

function loadSeenGuides(): Partial<Record<GuideGroup, boolean>> {
  try {
    const raw = localStorage.getItem(GUIDE_SEEN_KEY);
    return raw ? (JSON.parse(raw) as Partial<Record<GuideGroup, boolean>>) : {};
  } catch {
    return {};
  }
}

function markGuideSeen(group: GuideGroup): void {
  try {
    const prev = loadSeenGuides();
    localStorage.setItem(GUIDE_SEEN_KEY, JSON.stringify({...prev, [group]: true}));
  } catch {
    // Ignore quota errors
  }
}

interface ReaderComfortPrefs {
  brightness: number; // 40 to 100
  alwaysShowPage: boolean;
  tapEdgeScroll: boolean;
}

function loadComfortPrefs(): ReaderComfortPrefs {
  try {
    const raw = localStorage.getItem(READER_PREFS_KEY);
    if (!raw) return {brightness: 100, alwaysShowPage: true, tapEdgeScroll: false};
    const parsed = JSON.parse(raw) as Partial<ReaderComfortPrefs>;
    return {
      brightness:
        typeof parsed.brightness === 'number'
          ? Math.min(100, Math.max(40, Math.round(parsed.brightness)))
          : 100,
      alwaysShowPage: parsed.alwaysShowPage !== false,
      tapEdgeScroll: parsed.tapEdgeScroll === true,
    };
  } catch {
    return {brightness: 100, alwaysShowPage: true, tapEdgeScroll: false};
  }
}

const SHEET_SPRING = {type: 'spring' as const, stiffness: 390, damping: 34, mass: 0.85};

export const ReaderView: React.FC<ReaderViewProps> = ({
  series,
  chapters,
  initialChapterId,
  initialPage = 0,
  onClose,
  onOpenSupport,
}) => {
  const {
    user,
    profile,
    library,
    extensions,
    settings,
    updateSettings,
    saveReadingProgress,
    recordReadingSession,
    toggleFavorite,
    offlineChapters,
  } = useApp();
  const {soundEnabled, hapticsEnabled, setSoundEnabled, setHapticsEnabled} = useFeedbackPrefs();

  const libEntry = library[series.id];
  const isFavorited = Boolean(libEntry?.isFavorite);

  // Chapters sorted ascending by numeric chapter order for Prev/Next stepping
  const orderedChapters = useMemo(() => {
    return [...chapters].sort((a, b) => {
      const na = parseFloat(a.number);
      const nb = parseFloat(b.number);
      if (!Number.isNaN(na) && !Number.isNaN(nb)) return na - nb;
      return a.number.localeCompare(b.number);
    });
  }, [chapters]);

  const [currentChapterId, setCurrentChapterId] = useState(initialChapterId);
  const currentChapterIndex = useMemo(
    () => orderedChapters.findIndex((c) => c.id === currentChapterId),
    [orderedChapters, currentChapterId],
  );
  const currentChapter = orderedChapters[currentChapterIndex] ?? orderedChapters[0];

  const [mode, setMode] = useState<ReadingMode>(() => {
    if (series.format === 'manhwa') {
      return settings.defaultReadingMode === 'long_strip_gap' ? 'long_strip_gap' : 'long_strip';
    }
    return settings.defaultReadingMode === 'ltr' ? 'ltr' : 'rtl';
  });
  const isStripMode = mode === 'long_strip' || mode === 'long_strip_gap';

  const [zoomFit, setZoomFit] = useState<ZoomFit>(settings.defaultZoomFit);
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({x: 0, y: 0});
  const [hudVisible, setHudVisible] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [chapterListOpen, setChapterListOpen] = useState(false);
  const [chapterListDesc, setChapterListDesc] = useState(false);
  const [activeGuide, setActiveGuide] = useState<GuideGroup | null>(null);
  const pendingGuideRef = useRef<GuideGroup | null>(null);

  // Persisted lightweight comfort preferences (Night dimmer, always-show page, edge tap scroll)
  const [comfort, setComfort] = useState<ReaderComfortPrefs>(loadComfortPrefs);
  const updateComfort = useCallback((patch: Partial<ReaderComfortPrefs>) => {
    setComfort((prev) => {
      const next = {...prev, ...patch};
      try {
        localStorage.setItem(READER_PREFS_KEY, JSON.stringify(next));
      } catch {
        // Ignore quota errors
      }
      return next;
    });
  }, []);

  const [pages, setPages] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [loadedFromOffline, setLoadedFromOffline] = useState(false);
  const [currentPage, setCurrentPage] = useState(initialPage);
  const [reloadNonce, setReloadNonce] = useState(0);

  // Smooth Long Strip side-scrubber, bottom scrubber, & auto-scroll state
  const [scrollProgress, setScrollProgress] = useState(0);
  const [sideScrubbing, setSideScrubbing] = useState(false);
  const [bottomScrubbing, setBottomScrubbing] = useState(false);
  const [autoScrollSpeed, setAutoScrollSpeed] = useState<AutoScrollSpeed>(0);

  const stripContainerRef = useRef<HTMLDivElement | null>(null);
  const pagedStageRef = useRef<HTMLDivElement | null>(null);
  const sideRailRef = useRef<HTMLDivElement | null>(null);
  const pageRefs = useRef<Array<HTMLDivElement | null>>([]);
  const objectUrlsRef = useRef<string[]>([]);
  const scrollRafRef = useRef<number | null>(null);
  const prevZoomRef = useRef(1);
  const zoomRef = useRef(zoom);
  zoomRef.current = zoom;

  // Lock background page scroll while immersive reader is open (prevents duplicate outer scrollbar)
  useEffect(() => {
    const prevBodyOverflow = document.body.style.overflow;
    const prevHtmlOverflow = document.documentElement.style.overflow;
    document.body.style.overflow = 'hidden';
    document.documentElement.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevBodyOverflow;
      document.documentElement.style.overflow = prevHtmlOverflow;
    };
  }, []);

  // Show first-time controls guide once chapter pages are ready
  useEffect(() => {
    if (loading || error || pages.length === 0) return;
    const group = getGuideGroup(mode);
    const seen = loadSeenGuides();
    if (!seen[group]) {
      markGuideSeen(group);
      setActiveGuide(group);
    }
  }, [loading, error, pages.length, mode]);

  // If mode was switched inside Reader Settings, reveal the tap-zone guide right when Settings closes
  useEffect(() => {
    if (!settingsOpen && pendingGuideRef.current) {
      const next = pendingGuideRef.current;
      pendingGuideRef.current = null;
      markGuideSeen(next);
      setActiveGuide(next);
    }
  }, [settingsOpen]);

  const handleSwitchMode = useCallback(
    (nextMode: ReadingMode, persistDefault = false, fromSettings = false) => {
      setMode(nextMode);
      setAutoScrollSpeed(0);
      setZoom(1);
      setPan({x: 0, y: 0});
      if (persistDefault) {
        void updateSettings({defaultReadingMode: nextMode});
      }
      const nextGroup = getGuideGroup(nextMode);
      markGuideSeen(nextGroup);
      if (fromSettings) {
        pendingGuideRef.current = nextGroup;
      } else {
        setHudVisible(false);
        setActiveGuide(nextGroup);
      }
    },
    [updateSettings],
  );

  // Session telemetry refs
  const sessionStartRef = useRef(Date.now());
  const viewedPagesRef = useRef<Set<number>>(new Set([initialPage]));
  const completedChaptersRef = useRef<Set<string>>(new Set());

  // Touch & pointer gesture refs
  const touchStartRef = useRef<{x: number; y: number; time: number} | null>(null);
  const pinchStartRef = useRef<{dist: number; baseZoom: number} | null>(null);
  const dragStartRef = useRef<{x: number; y: number; baseX: number; baseY: number} | null>(null);
  const lastTapRef = useRef<number>(0);

  const flushSessionStats = useCallback(() => {
    const secondsDelta = Math.max(1, Math.round((Date.now() - sessionStartRef.current) / 1000));
    const pagesDelta = viewedPagesRef.current.size;
    const chaptersDelta = completedChaptersRef.current.size;
    sessionStartRef.current = Date.now();
    viewedPagesRef.current = new Set();
    completedChaptersRef.current = new Set();

    if (pagesDelta > 0 || chaptersDelta > 0) {
      void recordReadingSession({
        series,
        pagesDelta,
        secondsDelta: Math.min(secondsDelta, 3600),
        chaptersDelta,
      });
    }
  }, [recordReadingSession, series]);

  useEffect(() => {
    return () => {
      flushSessionStats();
      if (scrollRafRef.current) cancelAnimationFrame(scrollRafRef.current);
      for (const u of objectUrlsRef.current) {
        URL.revokeObjectURL(u);
      }
      objectUrlsRef.current = [];
    };
  }, [flushSessionStats]);

  // Load chapter pages (IndexedDB offline-first, then adapter)
  useEffect(() => {
    if (!currentChapter) return;
    let cancelled = false;

    const loadPages = async () => {
      setLoading(true);
      setError(null);
      setZoom(1);
      setPan({x: 0, y: 0});
      setAutoScrollSpeed(0);
      setScrollProgress(0);

      for (const u of objectUrlsRef.current) {
        URL.revokeObjectURL(u);
      }
      objectUrlsRef.current = [];

      try {
        const offlineUrls = await getOfflineChapterPages(currentChapter.id);
        if (offlineUrls && offlineUrls.length > 0) {
          if (cancelled) {
            offlineUrls.forEach((u) => URL.revokeObjectURL(u));
            return;
          }
          objectUrlsRef.current = offlineUrls;
          setPages(offlineUrls);
          setLoadedFromOffline(true);
          setLoading(false);
          return;
        }

        const adapter = resolveAdapter(series.sourceId, extensions);
        const fetched = await adapter.getChapterPages(currentChapter.id, {
          dataSaver: settings.dataSaver,
        });
        if (cancelled) return;
        if (!fetched.length) {
          throw new Error('No pages were returned for this chapter.');
        }
        setPages(fetched);
        setLoadedFromOffline(false);
        setLoading(false);
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'Unable to load chapter pages.');
          setLoading(false);
        }
      }
    };

    void loadPages();

    return () => {
      cancelled = true;
    };
  }, [currentChapter, series.sourceId, extensions, settings.dataSaver, reloadNonce]);

  // Preload next 3 pages in both paged & strip modes for effortless high-res scrolling
  useEffect(() => {
    if (!pages.length) return;
    const targets = [pages[currentPage + 1], pages[currentPage + 2], pages[currentPage + 3]].filter(Boolean);
    targets.forEach((src) => {
      const img = new Image();
      img.referrerPolicy = 'no-referrer';
      img.src = src;
    });
  }, [pages, currentPage]);

  // Persist reading progress
  useEffect(() => {
    if (!currentChapter || !pages.length) return;
    viewedPagesRef.current.add(currentPage);
    const isLast = currentPage >= pages.length - 1;
    if (isLast) {
      completedChaptersRef.current.add(currentChapter.id);
    }

    const timer = setTimeout(() => {
      void saveReadingProgress({
        series,
        chapter: currentChapter,
        pageIndex: currentPage,
        totalPages: pages.length,
        totalChapters: orderedChapters.length,
        completedChapter: isLast,
      });
    }, 350);
    return () => clearTimeout(timer);
  }, [
    currentChapter,
    currentPage,
    pages.length,
    orderedChapters.length,
    saveReadingProgress,
    series,
  ]);

  // Center horizontal scroll smoothly when zooming into Long Strip from 100%
  useEffect(() => {
    if (isStripMode && stripContainerRef.current) {
      const container = stripContainerRef.current;
      const prev = prevZoomRef.current;
      if (zoom > 1.01 && prev !== zoom) {
        const ratio = zoom / Math.max(1, prev);
        const centerX = container.scrollLeft + container.clientWidth / 2;
        const nextScrollLeft = Math.max(0, centerX * ratio - container.clientWidth / 2);
        requestAnimationFrame(() => {
          container.scrollLeft = nextScrollLeft;
        });
      } else if (zoom <= 1.01) {
        container.scrollLeft = 0;
      }
    }
    prevZoomRef.current = zoom;
  }, [zoom, isStripMode]);

  // Native two-finger touchpad pan & trackpad pinch-zoom for both Strip and Paged modes
  useEffect(() => {
    const el = isStripMode ? stripContainerRef.current : pagedStageRef.current;
    if (!el || loading || Boolean(error)) return;

    const handleWheel = (e: WheelEvent) => {
      // 1. Trackpad two-finger pinch-to-zoom (browsers fire wheel + ctrlKey)
      if (e.ctrlKey) {
        e.preventDefault();
        const factor = Math.exp(-e.deltaY * 0.009);
        setZoom((prev) => {
          const next = Math.min(3, Math.max(1, Number((prev * factor).toFixed(3))));
          if (next <= 1.02) {
            setPan({x: 0, y: 0});
            return 1;
          }
          return next;
        });
        return;
      }

      const activeZoom = zoomRef.current;

      // 2. Paged mode (RTL / LTR): two-finger touchpad movement pans smoothly when zoomed in
      if (!isStripMode && activeZoom > 1.02) {
        e.preventDefault();
        const maxX = Math.max(180, (activeZoom - 1) * el.clientWidth * 0.58);
        const maxY = Math.max(180, (activeZoom - 1) * el.clientHeight * 0.58);
        setPan((prev) => ({
          x: Math.max(-maxX, Math.min(maxX, prev.x - e.deltaX)),
          y: Math.max(-maxY, Math.min(maxY, prev.y - e.deltaY)),
        }));
        return;
      }

      // 3. Long Strip mode: two-finger touchpad 2D pan when zoomed in (prevents accidental browser back-swipe)
      if (isStripMode && activeZoom > 1.02 && (Math.abs(e.deltaX) > 0.2 || Math.abs(e.deltaY) > 0.2)) {
        e.preventDefault();
        el.scrollLeft += e.deltaX;
        el.scrollTop += e.deltaY;
      }
    };

    el.addEventListener('wheel', handleWheel, {passive: false});
    return () => el.removeEventListener('wheel', handleWheel);
  }, [isStripMode, loading, error]);

  // Smooth rAF-throttled scroll tracker for Long Strip & Long Strip (Gaps)
  const syncScrollMetrics = useCallback(() => {
    const container = stripContainerRef.current;
    if (!container || !pages.length) return;

    const maxScroll = Math.max(1, container.scrollHeight - container.clientHeight);
    const pct = Math.min(1, Math.max(0, container.scrollTop / maxScroll));
    setScrollProgress(pct);

    // Find page intersecting the vertical focal zone (top 38% of viewport)
    const focalY = container.scrollTop + container.clientHeight * 0.38;
    let matchedIdx = 0;
    for (let i = 0; i < pages.length; i++) {
      const el = pageRefs.current[i];
      if (!el) continue;
      const top = el.offsetTop;
      const bottom = top + el.offsetHeight;
      if (focalY >= top && focalY <= bottom) {
        matchedIdx = i;
        break;
      }
      if (top <= focalY) {
        matchedIdx = i;
      }
    }
    setCurrentPage(matchedIdx);
  }, [pages.length]);

  const handleStripScroll = useCallback(() => {
    if (scrollRafRef.current) return;
    scrollRafRef.current = requestAnimationFrame(() => {
      scrollRafRef.current = null;
      syncScrollMetrics();
    });
  }, [syncScrollMetrics]);

  // Smooth rAF auto-scroll for Long Strip modes (0.7x relaxed, 1x normal, 2x brisk)
  useEffect(() => {
    if (!isStripMode || autoScrollSpeed === 0 || loading) return;
    let frameId = 0;
    let lastTs = performance.now();
    const pixelsPerSecond =
      autoScrollSpeed === 1 ? 48 : autoScrollSpeed === 2 ? 96 : 195;

    const tick = (now: number) => {
      const dt = Math.min(0.05, (now - lastTs) / 1000);
      lastTs = now;
      const container = stripContainerRef.current;
      if (container) {
        const maxScroll = container.scrollHeight - container.clientHeight;
        if (container.scrollTop >= maxScroll - 2) {
          setAutoScrollSpeed(0);
          return;
        }
        container.scrollTop += pixelsPerSecond * dt;
      }
      frameId = requestAnimationFrame(tick);
    };

    frameId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frameId);
  }, [isStripMode, autoScrollSpeed, loading]);

  // Scroll to initialPage on load in strip modes
  useEffect(() => {
    if (isStripMode && !loading && initialPage > 0 && currentChapterId === initialChapterId) {
      const target = pageRefs.current[initialPage];
      if (target) {
        target.scrollIntoView({behavior: 'auto', block: 'start'});
        syncScrollMetrics();
      }
    }
  }, [isStripMode, loading, initialPage, currentChapterId, initialChapterId, syncScrollMetrics]);

  // Interactive right-edge vertical side scrubber for effortless fast long-strip scrolling
  const applySideRailPointer = useCallback((clientY: number) => {
    const rail = sideRailRef.current;
    const container = stripContainerRef.current;
    if (!rail || !container) return;
    const rect = rail.getBoundingClientRect();
    const ratio = Math.min(1, Math.max(0, (clientY - rect.top) / Math.max(1, rect.height)));
    const maxScroll = Math.max(0, container.scrollHeight - container.clientHeight);
    container.scrollTop = ratio * maxScroll;
    setScrollProgress(ratio);
    triggerFeedback('scrub');
    syncScrollMetrics();
  }, [syncScrollMetrics]);

  const handleSideRailPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    setAutoScrollSpeed(0);
    setSideScrubbing(true);
    applySideRailPointer(e.clientY);
  };

  const handleSideRailPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!sideScrubbing) return;
    e.stopPropagation();
    applySideRailPointer(e.clientY);
  };

  const handleSideRailPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!sideScrubbing) return;
    e.stopPropagation();
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    setSideScrubbing(false);
  };

  const switchChapter = useCallback(
    (nextIndex: number) => {
      const target = orderedChapters[nextIndex];
      if (!target) return;
      flushSessionStats();

      // Native Android APK Unity Ads hook: fires only between chapters inside the Android wrapper
      // and strictly respects Golden Cookie ad-free status + daily cap (zero effect on web browsers).
      if (nextIndex !== currentChapterIndex && typeof window !== 'undefined') {
        const nativeBridge = (
          window as unknown as {MudaiNative?: {showUnityInterstitial?: () => void}}
        ).MudaiNative;
        const isSupporter = Boolean(profile.isAdFree || profile.cookieSupporter);
        const maxDailyAds =
          user && !user.isAnonymous ? SIGNED_IN_MAX_DAILY_ADS : GUEST_MAX_DAILY_ADS;
        if (
          nativeBridge?.showUnityInterstitial &&
          canShowChapterSupportAd(isSupporter, maxDailyAds)
        ) {
          recordDailyAdView(maxDailyAds);
          try {
            nativeBridge.showUnityInterstitial();
          } catch {
            // Never interrupt reading flow if native ad bridge is unavailable
          }
        }
      }

      setAutoScrollSpeed(0);
      setCurrentChapterId(target.id);
      setCurrentPage(0);
      setScrollProgress(0);
      setZoom(1);
      setPan({x: 0, y: 0});
      if (stripContainerRef.current) {
        stripContainerRef.current.scrollTop = 0;
      }
    },
    [
      orderedChapters,
      flushSessionStats,
      currentChapterIndex,
      profile.isAdFree,
      profile.cookieSupporter,
      user,
    ],
  );

  const goNextPage = useCallback(() => {
    if (currentPage < pages.length - 1) {
      setCurrentPage((p) => p + 1);
      setZoom(1);
      setPan({x: 0, y: 0});
    } else if (currentChapterIndex < orderedChapters.length - 1) {
      switchChapter(currentChapterIndex + 1);
    }
  }, [currentPage, pages.length, currentChapterIndex, orderedChapters.length, switchChapter]);

  const goPrevPage = useCallback(() => {
    if (currentPage > 0) {
      setCurrentPage((p) => p - 1);
      setZoom(1);
      setPan({x: 0, y: 0});
    } else if (currentChapterIndex > 0) {
      switchChapter(currentChapterIndex - 1);
    }
  }, [currentPage, currentChapterIndex, switchChapter]);

  const adjustZoom = useCallback((delta: number) => {
    setZoom((prev) => {
      const next = Math.min(3, Math.max(1, Number((prev + delta).toFixed(2))));
      if (next <= 1) setPan({x: 0, y: 0});
      return next;
    });
  }, []);

  const resetZoom = useCallback(() => {
    setZoom(1);
    setPan({x: 0, y: 0});
  }, []);

  // Keyboard navigation
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (activeGuide) setActiveGuide(null);
        else if (chapterListOpen) setChapterListOpen(false);
        else if (settingsOpen) setSettingsOpen(false);
        else onClose();
        return;
      }
      if (e.key === '+' || e.key === '=') {
        adjustZoom(0.25);
        return;
      }
      if (e.key === '-') {
        adjustZoom(-0.25);
        return;
      }
      if (e.key === '0') {
        resetZoom();
        return;
      }
      if (isStripMode) {
        if (e.key === ' ' && stripContainerRef.current) {
          e.preventDefault();
          stripContainerRef.current.scrollBy({
            top: stripContainerRef.current.clientHeight * 0.78,
            behavior: 'smooth',
          });
        }
        return;
      }
      if (e.key === 'ArrowRight') {
        if (mode === 'rtl') goPrevPage();
        else goNextPage();
      } else if (e.key === 'ArrowLeft') {
        if (mode === 'rtl') goNextPage();
        else goPrevPage();
      } else if (e.key === ' ') {
        e.preventDefault();
        goNextPage();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    isStripMode,
    mode,
    activeGuide,
    settingsOpen,
    chapterListOpen,
    onClose,
    adjustZoom,
    resetZoom,
    goNextPage,
    goPrevPage,
  ]);

  // Double tap & tap zones
  const handleStageClick = (e: React.MouseEvent<HTMLDivElement>) => {
    const now = Date.now();
    if (now - lastTapRef.current < 280) {
      lastTapRef.current = 0;
      if (zoom > 1.05) {
        resetZoom();
      } else {
        setZoom(2);
      }
      return;
    }
    lastTapRef.current = now;

    if (isStripMode) {
      if (comfort.tapEdgeScroll && stripContainerRef.current) {
        const rect = e.currentTarget.getBoundingClientRect();
        const relY = (e.clientY - rect.top) / Math.max(1, rect.height);
        if (relY > 0.72) {
          stripContainerRef.current.scrollBy({
            top: stripContainerRef.current.clientHeight * 0.76,
            behavior: 'smooth',
          });
          return;
        }
        if (relY < 0.25) {
          stripContainerRef.current.scrollBy({
            top: -stripContainerRef.current.clientHeight * 0.76,
            behavior: 'smooth',
          });
          return;
        }
      }
      setHudVisible((v) => !v);
      return;
    }

    if (zoom > 1.05) {
      setHudVisible((v) => !v);
      return;
    }

    const rect = e.currentTarget.getBoundingClientRect();
    const relX = (e.clientX - rect.left) / rect.width;
    if (relX < 0.3) {
      if (mode === 'rtl') goNextPage();
      else goPrevPage();
    } else if (relX > 0.7) {
      if (mode === 'rtl') goPrevPage();
      else goNextPage();
    } else {
      setHudVisible((v) => !v);
    }
  };

  // Pinch-to-zoom + horizontal swipe on mobile
  const handleTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    if (autoScrollSpeed > 0) setAutoScrollSpeed(0);
    if (e.touches.length === 2) {
      const dx = e.touches[0].clientX - e.touches[1].clientX;
      const dy = e.touches[0].clientY - e.touches[1].clientY;
      pinchStartRef.current = {dist: Math.hypot(dx, dy), baseZoom: zoom};
      touchStartRef.current = null;
      return;
    }
    if (e.touches.length === 1) {
      const t = e.touches[0];
      if (!isStripMode && zoom > 1.05) {
        dragStartRef.current = {x: t.clientX, y: t.clientY, baseX: pan.x, baseY: pan.y};
      } else {
        touchStartRef.current = {x: t.clientX, y: t.clientY, time: Date.now()};
      }
    }
  };

  const handleTouchMove = (e: React.TouchEvent<HTMLDivElement>) => {
    if (e.touches.length === 2 && pinchStartRef.current) {
      const dx = e.touches[0].clientX - e.touches[1].clientX;
      const dy = e.touches[0].clientY - e.touches[1].clientY;
      const ratio = Math.hypot(dx, dy) / Math.max(1, pinchStartRef.current.dist);
      const nextZoom = Math.min(3, Math.max(1, Number((pinchStartRef.current.baseZoom * ratio).toFixed(2))));
      setZoom(nextZoom);
      if (nextZoom <= 1.02) setPan({x: 0, y: 0});
      return;
    }
    if (!isStripMode && e.touches.length === 1 && dragStartRef.current && zoom > 1.05) {
      const t = e.touches[0];
      const stage = pagedStageRef.current;
      const maxX = Math.max(180, (zoom - 1) * (stage?.clientWidth ?? 420) * 0.58);
      const maxY = Math.max(180, (zoom - 1) * (stage?.clientHeight ?? 680) * 0.58);
      const nx = Math.max(-maxX, Math.min(maxX, dragStartRef.current.baseX + (t.clientX - dragStartRef.current.x)));
      const ny = Math.max(-maxY, Math.min(maxY, dragStartRef.current.baseY + (t.clientY - dragStartRef.current.y)));
      setPan({x: nx, y: ny});
    }
  };

  const handleTouchEnd = (e: React.TouchEvent<HTMLDivElement>) => {
    pinchStartRef.current = null;
    dragStartRef.current = null;
    if (isStripMode || zoom > 1.05 || !touchStartRef.current) return;
    const changed = e.changedTouches[0];
    if (!changed) return;
    const dx = changed.clientX - touchStartRef.current.x;
    const dy = changed.clientY - touchStartRef.current.y;
    const dt = Date.now() - touchStartRef.current.time;
    touchStartRef.current = null;

    if (Math.abs(dx) > 48 && Math.abs(dx) > Math.abs(dy) * 1.2 && dt < 600) {
      if (dx < 0) {
        if (mode === 'rtl') goPrevPage();
        else goNextPage();
      } else {
        if (mode === 'rtl') goNextPage();
        else goPrevPage();
      }
    }
  };

  // Mouse drag pan when zoomed in on desktop
  const handleMouseDown = (e: React.MouseEvent<HTMLDivElement>) => {
    if (zoom <= 1.05 || isStripMode) return;
    dragStartRef.current = {x: e.clientX, y: e.clientY, baseX: pan.x, baseY: pan.y};
  };

  const handleMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!dragStartRef.current || zoom <= 1.05) return;
    const stage = pagedStageRef.current;
    const maxX = Math.max(200, (zoom - 1) * (stage?.clientWidth ?? 800) * 0.58);
    const maxY = Math.max(200, (zoom - 1) * (stage?.clientHeight ?? 800) * 0.58);
    const nx = Math.max(-maxX, Math.min(maxX, dragStartRef.current.baseX + (e.clientX - dragStartRef.current.x)));
    const ny = Math.max(-maxY, Math.min(maxY, dragStartRef.current.baseY + (e.clientY - dragStartRef.current.y)));
    setPan({x: nx, y: ny});
  };

  const handleMouseUp = () => {
    dragStartRef.current = null;
  };

  const handleScrub = (nextPage: number) => {
    setCurrentPage(nextPage);
    triggerFeedback('scrub');
    if (isStripMode) {
      const target = pageRefs.current[nextPage];
      if (target) {
        target.scrollIntoView({behavior: 'auto', block: 'start'});
        syncScrollMetrics();
      }
    }
  };

  const hasPrevChapter = currentChapterIndex > 0;
  const hasNextChapter = currentChapterIndex >= 0 && currentChapterIndex < orderedChapters.length - 1;
  const isChapterOffline = currentChapter ? Boolean(offlineChapters[currentChapter.id]) : false;

  const pagePct = useMemo(() => {
    if (pages.length <= 1) return 100;
    if (isStripMode) return Math.round(scrollProgress * 100);
    return Math.round((currentPage / (pages.length - 1)) * 100);
  }, [pages.length, isStripMode, scrollProgress, currentPage]);

  const scrubberRatio = useMemo(() => {
    if (pages.length <= 1) return 0;
    return Math.min(1, Math.max(0, currentPage / (pages.length - 1)));
  }, [currentPage, pages.length]);

  const displayedDrawerChapters = useMemo(
    () => (chapterListDesc ? [...orderedChapters].reverse() : orderedChapters),
    [orderedChapters, chapterListDesc],
  );

  const dimmerOpacity = Math.max(0, Math.min(0.62, (100 - comfort.brightness) / 100));

  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-black text-[#F5F7FA] select-none overflow-hidden">
      {/* Night Dimmer Overlay (pure non-interactive eye comfort tint) */}
      {dimmerOpacity > 0.01 && (
        <div
          aria-hidden="true"
          className="pointer-events-none fixed inset-0 z-25 bg-black transition-opacity duration-200"
          style={{opacity: dimmerOpacity}}
        />
      )}

      {/* Top Auto-Hiding Apple 3D Liquid Glass HUD */}
      <header
        className={`fixed top-0 left-0 right-0 z-30 px-2.5 sm:px-5 pt-2 pt-safe pointer-events-none transition-all duration-250 ease-out ${
          hudVisible ? 'translate-y-0 opacity-100' : '-translate-y-full opacity-0'
        }`}
      >
        <div className="liquid-glass-lens pointer-events-auto mx-auto flex h-14 max-w-5xl items-center justify-between gap-2 rounded-2xl px-2 sm:px-3.5">
          <div className="flex min-w-0 items-center gap-1.5 sm:gap-2">
            <button
              type="button"
              onClick={onClose}
              aria-label="Exit reader"
              className="flex min-h-[42px] min-w-[42px] items-center justify-center rounded-xl text-[#F5F7FA] hover:bg-white/10 transition-colors shrink-0"
            >
              <ArrowLeft className="h-5 w-5" />
            </button>

            <button
              type="button"
              onClick={() => setChapterListOpen(true)}
              aria-label="Open chapter list"
              className="min-w-0 rounded-xl px-2 py-1 text-left hover:bg-white/[0.08] transition-colors group"
            >
              <h2 className="truncate text-sm font-semibold text-[#F4F4F5]">
                {getDisplayTitle(series, settings.preferEnglishTitles)}
              </h2>
              <p className="flex items-center gap-1 truncate text-xs text-[#A1A1AA]">
                <span className="font-mono tabular-nums text-[#E4E4E7]">
                  Ch. {currentChapter?.number}
                </span>
                {currentChapter?.title && (
                  <span className="truncate">· {currentChapter.title}</span>
                )}
                {loadedFromOffline || isChapterOffline ? (
                  <span className="text-[#D4D4D8] shrink-0">· Offline</span>
                ) : null}
                <ChevronDown className="h-3.5 w-3.5 shrink-0 text-[#71717A] group-hover:text-white transition-colors" />
              </p>
            </button>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            <div className="liquid-glass-subtle hidden md:flex items-center rounded-xl p-1">
              {(
                [
                  ['long_strip', 'Strip'],
                  ['long_strip_gap', 'Strip + Gap'],
                  ['rtl', 'RTL'],
                  ['ltr', 'LTR'],
                ] as const
              ).map(([value, label]) => (
                <button
                  key={value}
                  type="button"
                  onClick={() => handleSwitchMode(value, false, false)}
                  className={`min-h-[32px] rounded-lg px-2.5 text-xs font-medium transition-all whitespace-nowrap ${
                    mode === value
                      ? 'liquid-glass-accent text-white'
                      : 'text-[#A1A1AA] hover:text-white'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={() => void toggleFavorite(series)}
              aria-label={isFavorited ? 'Remove from favorites' : 'Save to favorites'}
              className={`flex min-h-[42px] min-w-[42px] items-center justify-center rounded-xl transition-colors ${
                isFavorited
                  ? 'text-white bg-white/15'
                  : 'text-[#D4D4D8] hover:bg-white/10 hover:text-white'
              }`}
            >
              <Heart className={`h-4 w-4 ${isFavorited ? 'fill-current' : ''}`} />
            </button>

            <button
              type="button"
              onClick={() => setChapterListOpen(true)}
              aria-label="Chapters"
              className="flex min-h-[42px] min-w-[42px] items-center justify-center rounded-xl text-[#D4D4D8] hover:bg-white/10 hover:text-white transition-colors"
            >
              <List className="h-4 w-4" />
            </button>

            <button
              type="button"
              onClick={() => setSettingsOpen((v) => !v)}
              aria-label="Reader display settings"
              className={`flex min-h-[42px] min-w-[42px] items-center justify-center rounded-xl transition-all ${
                settingsOpen
                  ? 'liquid-glass-accent text-white'
                  : 'text-[#F4F4F5] hover:bg-white/10'
              }`}
            >
              <SlidersHorizontal className="h-4 w-4" />
            </button>
          </div>
        </div>
      </header>

      {/* Main Reader Viewport */}
      {loading ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-3 p-6">
          <div className="h-8 w-8 animate-spin rounded-full border-2 border-white/15 border-t-[#D4D4D8]" />
          <p className="text-sm text-[#A1A1AA]">Loading high-resolution pages...</p>
        </div>
      ) : error ? (
        <div className="flex flex-1 flex-col items-center justify-center p-6 text-center">
          <p className="text-base font-semibold text-[#F5F7FA]">Could not load chapter</p>
          <p className="mt-1.5 max-w-sm text-sm text-[#94A3B8]">{error}</p>
          <div className="mt-5 flex items-center gap-3">
            <button
              type="button"
              onClick={() => setReloadNonce((n) => n + 1)}
              className="liquid-glass-accent min-h-[44px] rounded-xl px-5 text-sm font-semibold text-white transition-all"
            >
              Retry
            </button>
            <button
              type="button"
              onClick={onClose}
              className="min-h-[44px] rounded-xl border border-white/12 bg-[#0B0D12] px-5 text-sm font-medium text-[#F5F7FA] hover:bg-[#12151E] transition-colors"
            >
              Back
            </button>
          </div>
        </div>
      ) : isStripMode ? (
        <div className="relative min-h-0 flex-1 overflow-hidden">
          <div
            ref={stripContainerRef}
            onScroll={handleStripScroll}
            onClick={handleStageClick}
            onTouchStart={handleTouchStart}
            onTouchMove={handleTouchMove}
            onTouchEnd={handleTouchEnd}
            style={{
              WebkitOverflowScrolling: 'touch',
              willChange: 'scroll-position',
            }}
            className="h-full w-full overflow-y-auto overflow-x-auto bg-black overscroll-contain overscroll-x-contain no-scrollbar"
          >
            <div
              className={`mx-auto flex flex-col items-center pt-16 pb-28 ${
                mode === 'long_strip_gap' ? 'gap-5 sm:gap-6 px-0 sm:px-4' : 'gap-0'
              }`}
              style={{
                width: `${Math.round(100 * zoom)}%`,
                maxWidth: zoom === 1 ? '820px' : `${Math.round(820 * zoom)}px`,
              }}
            >
              {pages.map((src, idx) => (
                <div
                  key={`${currentChapter?.id}_${idx}`}
                  data-page-index={idx}
                  ref={(el) => {
                    pageRefs.current[idx] = el;
                  }}
                  className={`w-full bg-black ${
                    mode === 'long_strip_gap'
                      ? 'overflow-hidden sm:rounded-lg ring-1 ring-white/6'
                      : ''
                  }`}
                >
                  <img
                    src={src}
                    alt={`${series.title} Chapter ${currentChapter?.number} page ${idx + 1}`}
                    referrerPolicy="no-referrer"
                    loading={idx < 4 ? 'eager' : 'lazy'}
                    decoding="async"
                    draggable={false}
                    className="block w-full h-auto select-none"
                  />
                </div>
              ))}

              {/* End-of-chapter 3D Liquid Glass transition card */}
              <div
                className="liquid-glass mt-10 w-[calc(100%-2rem)] max-w-md rounded-3xl px-5 py-7 text-center space-y-5"
                onClick={(e) => e.stopPropagation()}
              >
                <div>
                  <p className="font-mono text-xs text-[#A1A1AA] tabular-nums">
                    End of Chapter {currentChapter?.number}
                  </p>
                  <p className="mt-1 text-base font-semibold text-[#F4F4F5]">
                    {currentChapter?.title || 'Ready for the next chapter?'}
                  </p>
                </div>

                <div className="flex items-center justify-center gap-3">
                  {hasPrevChapter && (
                    <button
                      type="button"
                      onClick={() => switchChapter(currentChapterIndex - 1)}
                      className="liquid-glass-subtle min-h-[44px] rounded-xl px-4 text-sm font-medium text-[#F5F7FA] hover:bg-white/[0.10] transition-colors whitespace-nowrap"
                    >
                      Prev Chapter
                    </button>
                  )}
                  {hasNextChapter ? (
                    <button
                      type="button"
                      onClick={() => switchChapter(currentChapterIndex + 1)}
                      className="liquid-glass-accent min-h-[44px] rounded-xl px-5 text-sm font-semibold text-white transition-all active:scale-[0.98] whitespace-nowrap"
                    >
                      Next Chapter
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={onClose}
                      className="liquid-glass-accent min-h-[44px] rounded-xl px-5 text-sm font-semibold text-white transition-all active:scale-[0.98] whitespace-nowrap"
                    >
                      Finish Reading
                    </button>
                  )}
                </div>
              </div>
            </div>
          </div>

          {/* Small, Ultra-Transparent Monochrome Glass Side Scroller — ONLY visible when tapping middle */}
          <AnimatePresence>
            {pages.length > 1 && hudVisible && (
              <motion.div
                initial={{opacity: 0, x: 10}}
                animate={{opacity: 1, x: 0}}
                exit={{opacity: 0, x: 10}}
                transition={{duration: 0.18, ease: [0.16, 1, 0.3, 1]}}
                ref={sideRailRef}
                role="slider"
                aria-label="Fast vertical side scroll"
                aria-valuemin={1}
                aria-valuemax={pages.length}
                aria-valuenow={currentPage + 1}
                onPointerDown={handleSideRailPointerDown}
                onPointerMove={handleSideRailPointerMove}
                onPointerUp={handleSideRailPointerUp}
                onPointerCancel={handleSideRailPointerUp}
                onClick={(e) => e.stopPropagation()}
                className="fixed right-1.5 top-1/2 -translate-y-1/2 z-30 flex h-40 sm:h-48 w-9 touch-none cursor-ns-resize items-center justify-end pr-1.5"
              >
                {/* Compact transparent glass track */}
                <div
                  className={`liquid-scroll-track relative h-full rounded-full transition-all duration-150 ${
                    sideScrubbing ? 'w-2' : 'w-1.5'
                  }`}
                >
                  {/* Subtle translucent mist fill */}
                  <div
                    className="liquid-prism-fill-vertical absolute top-0 left-0 right-0 rounded-full opacity-75"
                    style={{height: `${Math.round(scrollProgress * 100)}%`}}
                  />
                  {/* Small transparent frosted crystal droplet thumb */}
                  <div
                    className={`absolute left-1/2 -translate-x-1/2 -translate-y-1/2 rounded-full transition-[width,height,box-shadow] duration-150 ${
                      sideScrubbing
                        ? 'liquid-scroll-thumb liquid-scroll-thumb-active h-7 w-2.5'
                        : 'liquid-scroll-thumb h-5 w-2'
                    }`}
                    style={{top: `${Math.min(94, Math.max(6, scrollProgress * 100))}%`}}
                  />
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      ) : (
        /* Paged Swipe Mode (RTL Manga / LTR Comic) with 2-finger Touchpad Pan & Pinch-Zoom */
        <div
          ref={pagedStageRef}
          onClick={handleStageClick}
          onTouchStart={handleTouchStart}
          onTouchMove={handleTouchMove}
          onTouchEnd={handleTouchEnd}
          onMouseDown={handleMouseDown}
          onMouseMove={handleMouseMove}
          onMouseUp={handleMouseUp}
          onMouseLeave={handleMouseUp}
          className={`relative flex flex-1 items-center justify-center overflow-hidden bg-black overscroll-none ${
            zoom > 1.05 ? 'cursor-grab active:cursor-grabbing' : 'cursor-pointer'
          }`}
        >
          {pages[currentPage] && (
            <img
              key={`${currentChapter?.id}_${currentPage}`}
              src={pages[currentPage]}
              alt={`${series.title} Chapter ${currentChapter?.number} page ${currentPage + 1}`}
              referrerPolicy="no-referrer"
              decoding="async"
              draggable={false}
              style={{
                transform: `translate3d(${pan.x}px, ${pan.y}px, 0) scale(${zoom})`,
                willChange: zoom > 1.02 ? 'transform' : undefined,
              }}
              className={`select-none ${
                zoom <= 1.02 ? 'transition-transform duration-150 ease-out' : ''
              } ${
                zoomFit === 'fit_height'
                  ? 'max-h-full max-w-full object-contain'
                  : zoomFit === 'fit_width'
                    ? 'w-full max-w-3xl max-h-full object-contain'
                    : 'max-w-none'
              }`}
            />
          )}

          {/* Subtle desktop side navigation buttons when HUD is visible */}
          {hudVisible && zoom <= 1.05 && (
            <>
              <button
                type="button"
                aria-label={mode === 'rtl' ? 'Next page' : 'Previous page'}
                onClick={(e) => {
                  e.stopPropagation();
                  if (mode === 'rtl') goNextPage();
                  else goPrevPage();
                }}
                className="liquid-glass-lens hidden sm:flex fixed left-4 top-1/2 -translate-y-1/2 z-20 min-h-[48px] min-w-[48px] items-center justify-center rounded-2xl text-white hover:scale-105 active:scale-95 transition-transform"
              >
                <ChevronLeft className="h-6 w-6" />
              </button>
              <button
                type="button"
                aria-label={mode === 'rtl' ? 'Previous page' : 'Next page'}
                onClick={(e) => {
                  e.stopPropagation();
                  if (mode === 'rtl') goPrevPage();
                  else goNextPage();
                }}
                className="liquid-glass-lens hidden sm:flex fixed right-4 top-1/2 -translate-y-1/2 z-20 min-h-[48px] min-w-[48px] items-center justify-center rounded-2xl text-white hover:scale-105 active:scale-95 transition-transform"
              >
                <ChevronRight className="h-6 w-6" />
              </button>
            </>
          )}
        </div>
      )}

      {/* Whisper-quiet corner readout when HUD is hidden (no bubble, no bar, zero distraction) */}
      {!loading && !error && pages.length > 0 && !hudVisible && comfort.alwaysShowPage && (
        <div className="pointer-events-none select-none fixed bottom-2.5 left-3.5 z-20 font-mono text-[10px] tracking-wide text-white/45 tabular-nums [text-shadow:0_1px_4px_rgba(0,0,0,0.95)]">
          ch. {currentChapter?.number} · {currentPage + 1}/{pages.length}
        </div>
      )}

      {/* First-Time & Mode-Switch Tap-Zone Guide Overlay (RTL, LTR, and Strip) */}
      <AnimatePresence>
        {activeGuide && !loading && !error && (
          <motion.div
            initial={{opacity: 0}}
            animate={{opacity: 1}}
            exit={{opacity: 0}}
            transition={{duration: 0.22}}
            onClick={() => setActiveGuide(null)}
            role="dialog"
            aria-label="Reader controls guide"
            className="fixed inset-0 z-45 flex flex-col bg-black/55 backdrop-blur-sm cursor-pointer"
          >
            {activeGuide === 'strip' ? (
              <div className="relative flex flex-1 flex-col items-center justify-center p-6">
                <motion.div
                  initial={{opacity: 0, scale: 0.95, y: 10}}
                  animate={{opacity: 1, scale: 1, y: 0}}
                  exit={{opacity: 0, scale: 0.96}}
                  transition={{duration: 0.22, ease: [0.16, 1, 0.3, 1]}}
                  className="liquid-glass-lens w-full max-w-xs rounded-3xl p-6 text-center space-y-4"
                >
                  <p className="font-mono text-[11px] tracking-wide text-[#A1A1AA]">
                    {mode === 'long_strip_gap' ? 'Long Strip (Gaps) Guide' : 'Long Strip Guide'}
                  </p>
                  <h3 className="text-lg font-semibold text-[#F4F4F5]">
                    Tap Middle for Controls
                  </h3>
                  <div className="space-y-2.5 text-xs text-[#D4D4D8] leading-relaxed text-left">
                    <p>
                      <strong className="text-white">Tap center</strong> — show or hide menus and the transparent glass side slider.
                    </p>
                    <p>
                      <strong className="text-white">Scroll vertically</strong> — glide seamlessly down through every panel.
                    </p>
                    <p>
                      <strong className="text-white">Pinch or double-tap</strong> — zoom in and pan freely with two fingers.
                    </p>
                  </div>
                  <p className="pt-1 font-mono text-[11px] text-[#A1A1AA]">
                    Tap anywhere to start reading
                  </p>
                </motion.div>
              </div>
            ) : (
              <div className="grid flex-1 grid-cols-[30%_40%_30%] h-full">
                {/* Left Tap Zone */}
                <div className="flex flex-col items-center justify-center border-r border-dashed border-white/20 bg-white/[0.03] px-3 text-center">
                  <div className="liquid-glass-subtle flex h-11 w-11 items-center justify-center rounded-2xl text-[#E4E4E7] mb-3">
                    <ChevronLeft className="h-5 w-5" />
                  </div>
                  <p className="text-sm font-semibold text-[#F4F4F5]">
                    {activeGuide === 'rtl' ? 'Next Page' : 'Prev Page'}
                  </p>
                  <p className="mt-1 text-[11px] text-[#A1A1AA]">Tap Left</p>
                </div>

                {/* Middle Tap Zone */}
                <div className="flex flex-col items-center justify-center px-4 text-center">
                  <motion.div
                    initial={{opacity: 0, scale: 0.95}}
                    animate={{opacity: 1, scale: 1}}
                    exit={{opacity: 0, scale: 0.96}}
                    className="liquid-glass-lens rounded-3xl px-5 py-6 max-w-[230px] space-y-2.5"
                  >
                    <p className="font-mono text-[11px] text-[#A1A1AA]">
                      {activeGuide === 'rtl' ? 'Manga · Right to Left' : 'Comic · Left to Right'}
                    </p>
                    <p className="text-base font-semibold text-[#F4F4F5]">Tap Middle</p>
                    <p className="text-xs text-[#D4D4D8] leading-relaxed">
                      Pop up the menu, chapters, and reading settings.
                    </p>
                    <p className="pt-1 font-mono text-[10px] text-[#A1A1AA]">
                      Tap anywhere to dismiss
                    </p>
                  </motion.div>
                </div>

                {/* Right Tap Zone */}
                <div className="flex flex-col items-center justify-center border-l border-dashed border-white/20 bg-white/[0.03] px-3 text-center">
                  <div className="liquid-glass-subtle flex h-11 w-11 items-center justify-center rounded-2xl text-[#E4E4E7] mb-3">
                    <ChevronRight className="h-5 w-5" />
                  </div>
                  <p className="text-sm font-semibold text-[#F4F4F5]">
                    {activeGuide === 'rtl' ? 'Prev Page' : 'Next Page'}
                  </p>
                  <p className="mt-1 text-[11px] text-[#A1A1AA]">Tap Right</p>
                </div>
              </div>
            )}
          </motion.div>
        )}
      </AnimatePresence>

      {/* In-Reader Quick Chapter Jump Drawer (3D Liquid Glass) */}
      <AnimatePresence>
        {chapterListOpen && (
          <motion.div
            initial={{opacity: 0}}
            animate={{opacity: 1}}
            exit={{opacity: 0}}
            transition={{duration: 0.18}}
            className="fixed inset-0 z-40 flex items-end sm:items-center justify-center bg-black/70 backdrop-blur-md p-0 sm:p-4"
            onClick={() => setChapterListOpen(false)}
          >
            <motion.div
              initial={{opacity: 0, y: 28, scale: 0.97}}
              animate={{opacity: 1, y: 0, scale: 1}}
              exit={{opacity: 0, y: 24, scale: 0.97}}
              transition={SHEET_SPRING}
              onClick={(e) => e.stopPropagation()}
              className="liquid-glass-modal flex max-h-[82vh] w-full max-w-md flex-col rounded-t-3xl sm:rounded-3xl pb-safe overflow-hidden"
            >
              <div className="flex items-center justify-between border-b border-white/10 px-5 py-4">
                <div>
                  <h3 className="text-base font-semibold text-[#F5F7FA]">Jump to Chapter</h3>
                  <p className="font-mono text-xs text-[#94A3B8] tabular-nums">
                    {orderedChapters.length}{' '}
                    {orderedChapters.length === 1 ? 'chapter' : 'chapters'} available
                  </p>
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setChapterListDesc((d) => !d)}
                    aria-label="Reverse chapter order"
                    className="liquid-glass-subtle inline-flex min-h-[38px] items-center gap-1.5 rounded-xl px-3 text-xs font-medium text-[#CBD5E1] hover:text-white transition-colors"
                  >
                    <ArrowUpDown className="h-3.5 w-3.5" />
                    <span>{chapterListDesc ? 'Newest' : 'Oldest'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setChapterListOpen(false)}
                    aria-label="Close chapter drawer"
                    className="liquid-glass-subtle flex min-h-[38px] min-w-[38px] items-center justify-center rounded-xl text-[#94A3B8] hover:text-white"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
              </div>

              <div className="flex-1 overflow-y-auto divide-y divide-white/8 px-3 py-2">
                {displayedDrawerChapters.map((ch) => {
                  const isCurrent = ch.id === currentChapter?.id;
                  const isRead = libEntry?.readChapterIds.includes(ch.id) ?? false;
                  const isSavedOffline = Boolean(offlineChapters[ch.id]);
                  const realIndex = orderedChapters.findIndex((c) => c.id === ch.id);

                  return (
                    <button
                      key={ch.id}
                      type="button"
                      onClick={() => {
                        if (realIndex >= 0 && !isCurrent) {
                          switchChapter(realIndex);
                        }
                        setChapterListOpen(false);
                      }}
                      className={`flex min-h-[52px] w-full items-center justify-between gap-3 rounded-xl px-3 py-2.5 text-left transition-colors ${
                        isCurrent
                          ? 'bg-white/12 text-white'
                          : 'hover:bg-white/[0.06]'
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span
                            className={`font-mono text-sm font-semibold tabular-nums ${
                              isCurrent
                                ? 'text-white'
                                : isRead
                                  ? 'text-[#71717A]'
                                  : 'text-[#F4F4F5]'
                            }`}
                          >
                            Ch. {ch.number}
                          </span>
                          {ch.title && (
                            <span
                              className={`truncate text-sm ${
                                isCurrent
                                  ? 'text-[#E4E4E7]'
                                  : isRead
                                    ? 'text-[#71717A]'
                                    : 'text-[#D4D4D8]'
                              }`}
                            >
                              {ch.title}
                            </span>
                          )}
                        </div>
                        <p className="text-[11px] text-[#71717A]">
                          {ch.scanlator || 'Chapter'}
                          {isSavedOffline ? ' · Saved offline' : ''}
                        </p>
                      </div>

                      <div className="shrink-0">
                        {isCurrent ? (
                          <span className="font-mono text-[11px] font-semibold text-[#E4E4E7]">
                            Reading
                          </span>
                        ) : isRead ? (
                          <Check className="h-4 w-4 text-[#71717A]" />
                        ) : null}
                      </div>
                    </button>
                  );
                })}
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Settings Bottom Sheet inside Reader (3D Liquid Glass) */}
      <AnimatePresence>
        {settingsOpen && (
          <motion.div
            initial={{opacity: 0}}
            animate={{opacity: 1}}
            exit={{opacity: 0}}
            transition={{duration: 0.18}}
            className="fixed inset-0 z-40 flex items-end sm:items-center justify-center bg-black/70 backdrop-blur-md p-0 sm:p-4"
            onClick={() => setSettingsOpen(false)}
          >
            <motion.div
              initial={{opacity: 0, y: 28, scale: 0.97}}
              animate={{opacity: 1, y: 0, scale: 1}}
              exit={{opacity: 0, y: 24, scale: 0.97}}
              transition={SHEET_SPRING}
              onClick={(e) => e.stopPropagation()}
              className="liquid-glass-modal w-full max-w-md rounded-t-3xl sm:rounded-3xl p-5 pb-safe space-y-5 max-h-[86vh] overflow-y-auto"
            >
              <div className="mx-auto h-1.5 w-10 rounded-full bg-white/20 sm:hidden" />
              <div className="flex items-center justify-between">
                <h3 className="text-base font-semibold">Reader Settings</h3>
                <div className="flex items-center gap-2">
                  {loadedFromOffline && (
                    <span className="inline-flex items-center gap-1.5 text-xs text-[#D4D4D8]">
                      <HardDrive className="h-3.5 w-3.5" />
                      Offline
                    </span>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      setSettingsOpen(false);
                      setHudVisible(false);
                      setActiveGuide(getGuideGroup(mode));
                    }}
                    className="liquid-glass-subtle inline-flex min-h-[34px] items-center gap-1.5 rounded-xl px-2.5 text-xs font-medium text-[#D4D4D8] hover:text-white transition-colors"
                  >
                    <HelpCircle className="h-3.5 w-3.5" />
                    <span>Tap Guide</span>
                  </button>
                </div>
              </div>

              <div>
                <p className="text-xs font-medium text-[#A1A1AA] mb-2">Reading Direction</p>
                <div className="grid grid-cols-2 gap-2">
                  {(
                    [
                      ['long_strip', 'Long Strip'],
                      ['long_strip_gap', 'Long Strip (Gaps)'],
                      ['rtl', 'Manga RTL'],
                      ['ltr', 'Comic LTR'],
                    ] as const
                  ).map(([val, label]) => (
                    <button
                      key={val}
                      type="button"
                      onClick={() => handleSwitchMode(val, true, true)}
                      className={`min-h-[44px] rounded-xl px-3 text-xs font-semibold transition-all whitespace-nowrap ${
                        mode === val
                          ? 'liquid-glass-accent text-white'
                          : 'liquid-glass-subtle text-[#A1A1AA] hover:text-white'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>

              {!isStripMode && (
                <div>
                  <p className="text-xs font-medium text-[#94A3B8] mb-2">Page Scaling</p>
                  <div className="grid grid-cols-3 gap-2">
                    {(
                      [
                        ['fit_height', 'Fit Screen'],
                        ['fit_width', 'Fit Width'],
                        ['original', 'Original'],
                      ] as const
                    ).map(([val, label]) => (
                      <button
                        key={val}
                        type="button"
                        onClick={() => {
                          setZoomFit(val);
                          resetZoom();
                          void updateSettings({defaultZoomFit: val});
                        }}
                        className={`min-h-[44px] rounded-xl text-xs font-semibold transition-all whitespace-nowrap ${
                          zoomFit === val
                            ? 'liquid-glass-accent text-white'
                            : 'liquid-glass-subtle text-[#94A3B8] hover:text-white'
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* Night Brightness Dimmer (Eye Comfort) */}
              <div className="border-t border-white/10 pt-4 space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="inline-flex items-center gap-2 text-sm font-medium text-[#F4F4F5]">
                    <Moon className="h-4 w-4 text-[#D4D4D8]" />
                    <span>Night Dimmer</span>
                  </span>
                  <span className="font-mono text-xs text-[#94A3B8] tabular-nums">
                    {comfort.brightness}%
                  </span>
                </div>
                <div className="relative flex items-center h-6">
                  <div className="h-2 w-full rounded-full bg-white/12 overflow-hidden">
                    <div
                      className="liquid-prism-fill h-full rounded-full"
                      style={{width: `${((comfort.brightness - 40) / 60) * 100}%`}}
                    />
                  </div>
                  <input
                    type="range"
                    min={40}
                    max={100}
                    step={5}
                    value={comfort.brightness}
                    onChange={(e) => updateComfort({brightness: Number(e.target.value)})}
                    aria-label="Screen night dimmer brightness"
                    className="liquid-range absolute inset-0 w-full cursor-pointer"
                  />
                </div>
              </div>

              {/* Simple Reading Comfort Toggles */}
              <div className="space-y-3.5 border-t border-white/10 pt-4">
                <div className="flex items-center justify-between gap-4">
                  <div>
                    <p className="text-sm font-medium text-[#F5F7FA]">Always Show Page Number</p>
                    <p className="text-xs text-[#94A3B8]">
                      Keep a subtle page counter visible even when controls hide.
                    </p>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={comfort.alwaysShowPage}
                    onClick={() => updateComfort({alwaysShowPage: !comfort.alwaysShowPage})}
                    className={`relative inline-flex h-7 w-12 shrink-0 items-center rounded-full transition-colors ${
                      comfort.alwaysShowPage ? 'liquid-prism-fill' : 'bg-white/15'
                    }`}
                  >
                    <span
                      className={`inline-block h-5 w-5 rounded-full bg-white transition-transform ${
                        comfort.alwaysShowPage ? 'translate-x-6' : 'translate-x-1'
                      }`}
                    />
                  </button>
                </div>

                {isStripMode && (
                  <div className="flex items-center justify-between gap-4">
                    <div>
                      <p className="text-sm font-medium text-[#F5F7FA]">Tap Edges to Scroll</p>
                      <p className="text-xs text-[#94A3B8]">
                        Tap bottom of screen to glide down, top to glide up, center for HUD.
                      </p>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={comfort.tapEdgeScroll}
                      onClick={() => updateComfort({tapEdgeScroll: !comfort.tapEdgeScroll})}
                      className={`relative inline-flex h-7 w-12 shrink-0 items-center rounded-full transition-colors ${
                        comfort.tapEdgeScroll ? 'liquid-prism-fill' : 'bg-white/15'
                      }`}
                    >
                      <span
                        className={`inline-block h-5 w-5 rounded-full bg-white transition-transform ${
                          comfort.tapEdgeScroll ? 'translate-x-6' : 'translate-x-1'
                        }`}
                      />
                    </button>
                  </div>
                )}

                {series.sourceId !== 'local' && (
                  <div className="flex items-center justify-between gap-4">
                    <div>
                      <p className="text-sm font-medium text-[#F5F7FA]">Data Saver Mode</p>
                      <p className="text-xs text-[#94A3B8]">
                        Load lighter compressed pages for faster cellular reading.
                      </p>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={settings.dataSaver}
                      onClick={() => void updateSettings({dataSaver: !settings.dataSaver})}
                      className={`relative inline-flex h-7 w-12 shrink-0 items-center rounded-full transition-colors ${
                        settings.dataSaver ? 'liquid-prism-fill' : 'bg-white/15'
                      }`}
                    >
                      <span
                        className={`inline-block h-5 w-5 rounded-full bg-white transition-transform ${
                          settings.dataSaver ? 'translate-x-6' : 'translate-x-1'
                        }`}
                      />
                    </button>
                  </div>
                )}
                <div className="flex items-center justify-between gap-4">
                  <div className="flex items-start gap-2.5">
                    <Volume2 className="mt-0.5 h-4 w-4 shrink-0 text-[#D4D4D8]" />
                    <div>
                      <p className="text-sm font-medium text-[#F4F4F5]">Click Sound Effects</p>
                      <p className="text-xs text-[#A1A1AA]">
                        Subtle Liquid Glass audio clicks when tapping controls.
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={soundEnabled}
                    onClick={() => setSoundEnabled(!soundEnabled)}
                    className={`relative inline-flex h-7 w-12 shrink-0 items-center rounded-full transition-colors ${
                      soundEnabled ? 'liquid-prism-fill' : 'bg-white/15'
                    }`}
                  >
                    <span
                      className={`inline-block h-5 w-5 rounded-full bg-white transition-transform ${
                        soundEnabled ? 'translate-x-6' : 'translate-x-1'
                      }`}
                    />
                  </button>
                </div>

                <div className="flex items-center justify-between gap-4">
                  <div className="flex items-start gap-2.5">
                    <Vibrate className="mt-0.5 h-4 w-4 shrink-0 text-[#A1A1AA]" />
                    <div>
                      <p className="text-sm font-medium text-[#F4F4F5]">Haptic Vibration</p>
                      <p className="text-xs text-[#A1A1AA]">
                        Tactile vibration feedback on iPhone &amp; Android.
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={hapticsEnabled}
                    onClick={() => setHapticsEnabled(!hapticsEnabled)}
                    className={`relative inline-flex h-7 w-12 shrink-0 items-center rounded-full transition-colors ${
                      hapticsEnabled ? 'liquid-prism-fill' : 'bg-white/15'
                    }`}
                  >
                    <span
                      className={`inline-block h-5 w-5 rounded-full bg-white transition-transform ${
                        hapticsEnabled ? 'translate-x-6' : 'translate-x-1'
                      }`}
                    />
                  </button>
                </div>
              </div>

              <button
                type="button"
                onClick={() => setSettingsOpen(false)}
                className="liquid-glass-subtle min-h-[44px] w-full rounded-xl text-sm font-semibold text-white hover:bg-white/15 transition-colors"
              >
                Done
              </button>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Bottom Auto-Hiding Monochrome Liquid Glass Controls Capsule (only visible when tapping middle) */}
      <footer
        className={`fixed bottom-0 left-0 right-0 z-30 px-2.5 sm:px-5 pb-2.5 pb-safe pointer-events-none transition-all duration-250 ease-out ${
          hudVisible ? 'translate-y-0 opacity-100' : 'translate-y-full opacity-0'
        }`}
      >
        <div className="liquid-glass-lens pointer-events-auto mx-auto max-w-4xl rounded-3xl px-4 py-2.5 space-y-2">
          {/* Transparent glass page scrubber shown only in paged RTL/LTR modes (Long Strip uses the compact glass side slider) */}
          {!isStripMode && (
            <div className="flex items-center gap-3">
              <span className="font-mono text-xs font-semibold text-[#F4F4F5] tabular-nums whitespace-nowrap">
                {pages.length ? `Pg ${currentPage + 1} / ${pages.length}` : '0 / 0'}
              </span>

              <div className="relative flex flex-1 items-center h-6">
                <AnimatePresence>
                  {bottomScrubbing && pages.length > 0 && (
                    <motion.div
                      initial={{opacity: 0, y: 6, scale: 0.92}}
                      animate={{opacity: 1, y: 0, scale: 1}}
                      exit={{opacity: 0, y: 4, scale: 0.94}}
                      transition={{duration: 0.14}}
                      style={{
                        left: `${Math.min(92, Math.max(8, scrubberRatio * 100))}%`,
                      }}
                      className="liquid-glass-lens pointer-events-none absolute -top-10 -translate-x-1/2 rounded-full px-3 py-1 font-mono text-xs font-semibold text-white whitespace-nowrap tabular-nums"
                    >
                      Page {currentPage + 1} of {pages.length}
                      <span className="ml-1.5 text-[#A1A1AA]">{pagePct}%</span>
                    </motion.div>
                  )}
                </AnimatePresence>

                <div className="pointer-events-none relative h-1.5 w-full rounded-full bg-white/10 overflow-hidden border border-white/12">
                  <div
                    className="h-full rounded-full bg-white/35 transition-[width] duration-75"
                    style={{width: `${scrubberRatio * 100}%`}}
                  />
                </div>

                <input
                  type="range"
                  min={0}
                  max={Math.max(0, pages.length - 1)}
                  value={Math.min(currentPage, Math.max(0, pages.length - 1))}
                  onChange={(e) => handleScrub(Number(e.target.value))}
                  onPointerDown={() => setBottomScrubbing(true)}
                  onPointerUp={() => setBottomScrubbing(false)}
                  onPointerCancel={() => setBottomScrubbing(false)}
                  onBlur={() => setBottomScrubbing(false)}
                  aria-label="Page progress scrubber"
                  className="liquid-range absolute inset-0 w-full cursor-pointer"
                />
              </div>

              <span className="font-mono text-xs text-[#A1A1AA] tabular-nums w-10 text-right shrink-0">
                {Math.round(zoom * 100)}%
              </span>
            </div>
          )}

          {/* Controls row */}
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1">
              <button
                type="button"
                disabled={!hasPrevChapter}
                onClick={() => switchChapter(currentChapterIndex - 1)}
                className="min-h-[42px] rounded-xl px-3 text-xs font-medium text-[#F4F4F5] hover:bg-white/10 disabled:opacity-35 transition-colors whitespace-nowrap"
              >
                Prev Ch
              </button>
              <button
                type="button"
                disabled={!hasNextChapter}
                onClick={() => switchChapter(currentChapterIndex + 1)}
                className="min-h-[42px] rounded-xl px-3 text-xs font-medium text-[#F4F4F5] hover:bg-white/10 disabled:opacity-35 transition-colors whitespace-nowrap"
              >
                Next Ch
              </button>
              {isStripMode && pages.length > 0 && (
                <span className="hidden sm:inline-block ml-1.5 font-mono text-xs text-[#A1A1AA] tabular-nums whitespace-nowrap">
                  Pg {currentPage + 1}/{pages.length} · {Math.round(zoom * 100)}%
                </span>
              )}
            </div>

            <div className="flex items-center gap-1">
              {isStripMode && (
                <button
                  type="button"
                  onClick={() =>
                    setAutoScrollSpeed((prev) => ((prev + 1) % 4) as AutoScrollSpeed)
                  }
                  aria-label="Toggle smooth auto scroll"
                  className={`inline-flex min-h-[42px] items-center gap-1.5 rounded-xl px-3 text-xs font-semibold transition-all whitespace-nowrap ${
                    autoScrollSpeed > 0
                      ? 'liquid-glass-accent text-white'
                      : 'text-[#CBD5E1] hover:bg-white/10 hover:text-white'
                  }`}
                >
                  {autoScrollSpeed > 0 ? (
                    <Pause className="h-3.5 w-3.5" />
                  ) : (
                    <Play className="h-3.5 w-3.5" />
                  )}
                  <span className="tabular-nums">
                    {autoScrollSpeed === 0
                      ? 'Auto'
                      : autoScrollSpeed === 1
                        ? '0.7x'
                        : autoScrollSpeed === 2
                          ? '1x'
                          : '2x'}
                  </span>
                </button>
              )}

              <button
                type="button"
                onClick={() => adjustZoom(-0.25)}
                disabled={zoom <= 1}
                aria-label="Zoom out"
                className="flex min-h-[42px] min-w-[42px] items-center justify-center rounded-xl text-[#F5F7FA] hover:bg-white/10 disabled:opacity-35 transition-colors"
              >
                <ZoomOut className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={resetZoom}
                disabled={zoom === 1}
                aria-label="Reset zoom"
                className="flex min-h-[42px] min-w-[42px] items-center justify-center rounded-xl text-[#94A3B8] hover:bg-white/10 hover:text-white disabled:opacity-35 transition-colors"
              >
                <RotateCcw className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => adjustZoom(0.25)}
                disabled={zoom >= 3}
                aria-label="Zoom in"
                className="flex min-h-[42px] min-w-[42px] items-center justify-center rounded-xl text-[#F5F7FA] hover:bg-white/10 disabled:opacity-35 transition-colors"
              >
                <ZoomIn className="h-4 w-4" />
              </button>
              {!isStripMode && (
                <button
                  type="button"
                  onClick={() =>
                    setZoomFit((prev) => (prev === 'fit_height' ? 'fit_width' : 'fit_height'))
                  }
                  aria-label="Toggle fit width or screen"
                  className="hidden sm:flex min-h-[42px] min-w-[42px] items-center justify-center rounded-xl text-[#94A3B8] hover:bg-white/10 hover:text-white transition-colors"
                >
                  {zoomFit === 'fit_height' ? (
                    <Maximize2 className="h-4 w-4" />
                  ) : (
                    <Minimize2 className="h-4 w-4" />
                  )}
                </button>
              )}
            </div>
          </div>
        </div>
      </footer>
    </div>
  );
};
