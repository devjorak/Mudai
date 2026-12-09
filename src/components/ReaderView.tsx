import React, {useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState} from 'react';
import {AnimatePresence, motion} from 'motion/react';
import {
  ArrowLeft,
  ArrowUpDown,
  Bookmark,
  BookOpen,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Clock,
  Copy,
  Download,
  EyeOff,
  HardDrive,
  Heart,
  HelpCircle,
  Maximize2,
  Minimize2,
  Moon,
  Pause,
  Play,
  RefreshCw,
  Repeat,
  RotateCcw,
  Search,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  Vibrate,
  Volume2,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import {useApp} from '../context/AppContext';
import {LiquidSegmentedControl, LiquidSlider, LiquidSwitch} from './LiquidControls';
import {copyTextToClipboard, NativeActionSheet, useLongPress} from './NativeCopySheet';
import {triggerFeedback, useFeedbackPrefs} from '../services/feedbackService';
import {notifyNativeChapterCompleted} from '../services/adMobBridge';
import {getOfflineChapterPages} from '../services/offlineStore';
import {
  addPageMoment,
  buildPageFilterCss,
  getCachedChapterPages,
  getCanvasBgClass,
  getIncognitoMode,
  getPageMoments,
  loadReaderProPrefs,
  removePageMoment,
  saveReaderProPrefs,
  setCachedChapterPages,
  setIncognitoMode,
  subscribeIncognitoMode,
  type PageMomentPin,
  type ReaderCanvasBg,
  type ReaderColorFilter,
  type ReaderProPrefs,
} from '../services/readerEnhancements';
import {getDisplayTitle, resolveAdapter} from '../services/sourceRegistry';
import type {Chapter, ReadingMode, Series, ZoomFit} from '../types/reader';

interface ReaderViewProps {
  series: Series;
  chapters: Chapter[];
  initialChapterId: string;
  initialPage?: number;
  onClose: () => void;
}

type AutoScrollSpeed = 0 | 1 | 2 | 3 | 4 | 5 | 6;
const AUTO_SCROLL_PX_PER_SEC: Record<AutoScrollSpeed, number> = {
  0: 0,
  1: 65,
  2: 130,
  3: 210,
  4: 315,
  5: 445,
  6: 620,
};

const READER_PREFS_KEY = 'mudai_reader_comfort_v1';
const GUIDE_SEEN_KEY = 'mudai_reader_guide_seen_v1';

// Exact integer geometry for the vertical Long Strip side scrubber (120fps pure GPU compositing)
const SIDE_TRACK_PAD = 4;
const SIDE_THUMB_H = 56;
const SIDE_THUMB_HALF = SIDE_THUMB_H / 2;
const SIDE_EDGE_INSET = SIDE_TRACK_PAD + SIDE_THUMB_HALF;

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
}) => {
  const {
    library,
    extensions,
    settings,
    updateSettings,
    saveReadingProgress,
    recordReadingSession,
    toggleFavorite,
    offlineChapters,
    downloadChapter,
    notify,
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

  // Download While Reading: silently saves the active chapter + next N chapters offline
  const [bgDownloadingNum, setBgDownloadingNum] = useState<string | null>(null);
  const offlineChaptersRef = useRef(offlineChapters);
  useEffect(() => {
    offlineChaptersRef.current = offlineChapters;
  }, [offlineChapters]);
  const bgAttemptedRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    bgAttemptedRef.current.clear();
  }, [series.id]);

  useEffect(() => {
    if (
      !settings.autoDownloadWhileReading ||
      series.sourceId === 'local' ||
      !currentChapter ||
      currentChapterIndex < 0
    ) {
      setBgDownloadingNum(null);
      return;
    }

    let cancelled = false;
    const aheadCount = Math.max(1, Math.min(10, settings.autoDownloadAheadCount ?? 3));
    const queue = [
      currentChapter,
      ...orderedChapters.slice(currentChapterIndex + 1, currentChapterIndex + 1 + aheadCount),
    ];

    const timer = window.setTimeout(() => {
      void (async () => {
        for (const ch of queue) {
          if (cancelled) break;
          if (offlineChaptersRef.current[ch.id] || bgAttemptedRef.current.has(ch.id)) {
            continue;
          }
          bgAttemptedRef.current.add(ch.id);
          setBgDownloadingNum(ch.number);
          try {
            await downloadChapter(series, ch, {silent: true});
          } catch {
            // Keep reading smooth and uninterrupted if a background chapter fails
          }
        }
        if (!cancelled) setBgDownloadingNum(null);
      })();
    }, 1400);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      setBgDownloadingNum(null);
    };
  }, [
    settings.autoDownloadWhileReading,
    settings.autoDownloadAheadCount,
    series,
    currentChapter,
    currentChapterIndex,
    orderedChapters,
    downloadChapter,
  ]);

  const [mode, setMode] = useState<ReadingMode>(() => {
    if (series.format === 'manhwa') {
      return settings.defaultReadingMode === 'long_strip_gap' ? 'long_strip_gap' : 'long_strip';
    }
    return settings.defaultReadingMode === 'ltr' ? 'ltr' : 'rtl';
  });
  const isStripMode = mode === 'long_strip' || mode === 'long_strip_gap';

  const [zoomFit, setZoomFit] = useState<ZoomFit>(() =>
    series.format === 'manga' && settings.defaultZoomFit === 'fit_width'
      ? 'fit_height'
      : settings.defaultZoomFit,
  );
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({x: 0, y: 0});
  const [swipeOffsetX, setSwipeOffsetX] = useState(0);
  const [swipeDragging, setSwipeDragging] = useState(false);
  const [hudVisible, setHudVisible] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [chapterListOpen, setChapterListOpen] = useState(false);
  const [drawerTab, setDrawerTab] = useState<'chapters' | 'pins'>('chapters');
  const [chapterListDesc, setChapterListDesc] = useState(false);
  const [chapterSearch, setChapterSearch] = useState('');
  const [activeGuide, setActiveGuide] = useState<GuideGroup | null>(null);
  const pendingGuideRef = useRef<GuideGroup | null>(null);
  const activeChapterRowRef = useRef<HTMLButtonElement | null>(null);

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

  // Pro reader preferences (page-only color filters, dual-page, custom gap/padding, ambient glow, ETA)
  const [proPrefs, setProPrefs] = useState<ReaderProPrefs>(loadReaderProPrefs);
  const updateProPrefs = useCallback((patch: Partial<ReaderProPrefs>) => {
    setProPrefs((prev) => {
      const next = saveReaderProPrefs({...prev, ...patch});
      return next;
    });
  }, []);

  // Incognito Reading Mode
  const [incognito, setIncognito] = useState<boolean>(getIncognitoMode);
  useEffect(() => subscribeIncognitoMode(setIncognito), []);
  const toggleIncognito = useCallback(
    (next: boolean) => {
      setIncognitoMode(next);
      setIncognito(next);
      notify(next ? 'Incognito active — reading history paused.' : 'Incognito turned off.');
    },
    [notify],
  );

  // Page Moment Pins (bookmark specific panels)
  const [momentPins, setMomentPins] = useState<PageMomentPin[]>(() => getPageMoments(series.id));
  useEffect(() => {
    setMomentPins(getPageMoments(series.id));
  }, [series.id]);

  const [titleMenuOpen, setTitleMenuOpen] = useState(false);
  const readerTitleLongPress = useLongPress(() => setTitleMenuOpen(true));

  // Dual-page wide landscape spread detection + per-page retry states
  const [widePages, setWidePages] = useState<Record<number, boolean>>({});
  const [failedPages, setFailedPages] = useState<Record<number, boolean>>({});
  const [firstPageReady, setFirstPageReady] = useState(false);
  const [pageRetryNonce, setPageRetryNonce] = useState<Record<number, number>>({});
  const [failoverLoading, setFailoverLoading] = useState(false);
  const [failoverSourceName, setFailoverSourceName] = useState<string | null>(null);

  const [pages, setPages] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [loadedFromOffline, setLoadedFromOffline] = useState(false);
  const [currentPage, setCurrentPage] = useState(initialPage);
  const [reloadNonce, setReloadNonce] = useState(0);

  const failedPageCount = useMemo(
    () => Object.values(failedPages).filter(Boolean).length,
    [failedPages],
  );
  const showStripBookLoader =
    pages.length > 0 && !firstPageReady && failedPageCount < pages.length;

  // Live reading pace tracker for dynamic chapter ETA (~3m left)
  const chapterOpenedAtRef = useRef(Date.now());
  const [paceSecPerPage, setPaceSecPerPage] = useState(7.5);
  const prefetchedChapterRef = useRef<string | null>(null);
  const lastStripScrollAtRef = useRef<number>(0);
  const touchHaltedScrollRef = useRef<boolean>(false);

  // Smooth Long Strip side-scrubber & auto-scroll state (pure ref-driven progress for zero-lag 120fps scrubbing)
  const scrollProgressRef = useRef(0);
  const currentPageRef = useRef(currentPage);
  currentPageRef.current = currentPage;
  const pagesCountRef = useRef(pages.length);
  pagesCountRef.current = pages.length;
  const [sideScrubbing, setSideScrubbing] = useState(false);
  const [autoScrollSpeed, setAutoScrollSpeed] = useState<AutoScrollSpeed>(0);
  const [undoJumpPage, setUndoJumpPage] = useState<number | null>(null);

  const stripContainerRef = useRef<HTMLDivElement | null>(null);
  const pagedStageRef = useRef<HTMLDivElement | null>(null);
  const sideTrackRef = useRef<HTMLDivElement | null>(null);
  const sideFillRef = useRef<HTMLDivElement | null>(null);
  const sideThumbRef = useRef<HTMLDivElement | null>(null);
  const sideBubbleRef = useRef<HTMLDivElement | null>(null);
  const sideCalloutPageRef = useRef<HTMLSpanElement | null>(null);
  const sideCalloutPctRef = useRef<HTMLSpanElement | null>(null);
  const sideFooterPageRef = useRef<HTMLSpanElement | null>(null);
  const sideRailRectRef = useRef<DOMRect | null>(null);
  const scrubMaxScrollRef = useRef(0);
  const scrubMaxScrollAtRef = useRef(0);
  const isSideScrubbingRef = useRef(false);
  const scrubStartPageRef = useRef(0);
  const undoJumpTimerRef = useRef<number | null>(null);
  const scrubLockUntilRef = useRef(0);
  const scrubTargetRatioRef = useRef<number | null>(null);
  const scrubRafRef = useRef<number | null>(null);
  const lastScrubHapticStepRef = useRef(-1);
  const initialScrollAppliedRef = useRef<string | null>(null);
  const pageRefs = useRef<Array<HTMLDivElement | null>>([]);
  const objectUrlsRef = useRef<string[]>([]);
  const scrollRafRef = useRef<number | null>(null);
  const prevZoomRef = useRef(1);
  const zoomRef = useRef(zoom);
  zoomRef.current = zoom;

  useEffect(() => {
    return () => {
      if (undoJumpTimerRef.current) {
        window.clearTimeout(undoJumpTimerRef.current);
      }
    };
  }, []);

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
      setSwipeOffsetX(0);
      setSwipeDragging(false);
      // Ensure paged manga/comic view defaults to Full Page so zero edges are ever cut off
      if (nextMode === 'rtl' || nextMode === 'ltr') {
        setZoomFit((prev) => (prev === 'fit_width' ? 'fit_height' : prev));
      }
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
  const swipePointerRef = useRef<{
    pointerId: number;
    x: number;
    y: number;
    time: number;
    lockedAxis: 'none' | 'x' | 'y';
  } | null>(null);
  const activePointersRef = useRef<Set<number>>(new Set());
  const didSwipeRef = useRef<boolean>(false);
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
      if (scrubRafRef.current) cancelAnimationFrame(scrubRafRef.current);
      for (const u of objectUrlsRef.current) {
        URL.revokeObjectURL(u);
      }
      objectUrlsRef.current = [];
    };
  }, [flushSessionStats]);

  // Load chapter pages (IndexedDB offline-first -> 24h chapter cache -> adapter)
  useEffect(() => {
    if (!currentChapter) return;
    let cancelled = false;

    const loadPages = async () => {
      setLoading(true);
      setError(null);
      setFailoverSourceName(null);
      setWidePages({});
      setFailedPages({});
      setFirstPageReady(false);
      setPageRetryNonce({});
      setZoom(1);
      setPan({x: 0, y: 0});
      setAutoScrollSpeed(0);
      scrollProgressRef.current = 0;
      chapterOpenedAtRef.current = Date.now();
      prefetchedChapterRef.current = null;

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

        // Instant open from 24-hour chapter page cache (unless manually retried)
        if (reloadNonce === 0) {
          const cached = getCachedChapterPages(currentChapter.id, settings.dataSaver);
          if (cached && cached.length > 0) {
            setPages(cached);
            setLoadedFromOffline(false);
            setLoading(false);
            return;
          }
        }

        const adapter = resolveAdapter(series.sourceId, extensions);
        const fetched = await adapter.getChapterPages(currentChapter.id, {
          dataSaver: settings.dataSaver,
        });
        if (cancelled) return;
        if (!fetched.length) {
          throw new Error('No pages were returned for this chapter.');
        }
        setCachedChapterPages(currentChapter.id, fetched, settings.dataSaver);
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

  // Priority preload: current page first, then 4 pages ahead in parallel
  useEffect(() => {
    if (!pages.length) return;
    const targets = [
      pages[currentPage],
      pages[currentPage + 1],
      pages[currentPage - 1],
      pages[currentPage + 2],
      pages[currentPage + 3],
      pages[currentPage + 4],
    ].filter(Boolean);
    targets.forEach((src) => {
      const img = new Image();
      img.referrerPolicy = 'no-referrer';
      img.src = src;
    });

    // Update rolling reading pace for live chapter ETA
    const viewedCount = viewedPagesRef.current.size;
    if (viewedCount >= 3) {
      const elapsedSec = (Date.now() - chapterOpenedAtRef.current) / 1000;
      const observed = Math.max(2, Math.min(35, elapsedSec / viewedCount));
      setPaceSecPerPage((prev) => prev * 0.65 + observed * 0.35);
    }

    // Background Next-Chapter Prefetch once user reaches >= 70% of current chapter
    const nextChapter = orderedChapters[currentChapterIndex + 1];
    if (
      nextChapter &&
      series.sourceId !== 'local' &&
      pages.length >= 3 &&
      currentPage / Math.max(1, pages.length - 1) >= 0.7 &&
      prefetchedChapterRef.current !== nextChapter.id
    ) {
      prefetchedChapterRef.current = nextChapter.id;
      const cachedNext = getCachedChapterPages(nextChapter.id, settings.dataSaver);
      if (cachedNext && cachedNext.length > 0) {
        cachedNext.slice(0, 2).forEach((src) => {
          const img = new Image();
          img.referrerPolicy = 'no-referrer';
          img.src = src;
        });
      } else {
        const adapter = resolveAdapter(series.sourceId, extensions);
        void adapter
          .getChapterPages(nextChapter.id, {dataSaver: settings.dataSaver})
          .then((nextUrls) => {
            if (!nextUrls.length) return;
            setCachedChapterPages(nextChapter.id, nextUrls, settings.dataSaver);
            nextUrls.slice(0, 2).forEach((src) => {
              const img = new Image();
              img.referrerPolicy = 'no-referrer';
              img.src = src;
            });
          })
          .catch(() => {});
      }
    }
  }, [
    pages,
    currentPage,
    orderedChapters,
    currentChapterIndex,
    series.sourceId,
    extensions,
    settings.dataSaver,
  ]);

  // Cross-Source Chapter Failover: try finding the same chapter on another enabled source
  const handleTryAnotherSource = useCallback(async () => {
    if (!currentChapter || failoverLoading) return;
    const altSources = extensions.filter(
      (e) => e.enabled && e.type !== 'local' && e.id !== series.sourceId,
    );
    if (altSources.length === 0) {
      notify('No other enabled sources available. Add another extension in Sources.', 'error');
      return;
    }
    setFailoverLoading(true);
    try {
      const targetNum = parseFloat(currentChapter.number);
      const searchTitle = getDisplayTitle(series, true);
      for (const ext of altSources.slice(0, 4)) {
        try {
          const adapter = resolveAdapter(ext.id, extensions);
          const matches = await adapter.search({
            query: searchTitle,
            author: '',
            genres: [],
            format: 'all',
            sourceId: ext.id,
          });
          const bestSeries = matches[0];
          if (!bestSeries) continue;
          const altChapters = await adapter.getChapters(bestSeries.id);
          const matchedCh = altChapters.find((c) => {
            if (c.number.trim() === currentChapter.number.trim()) return true;
            const n = parseFloat(c.number);
            return !Number.isNaN(targetNum) && !Number.isNaN(n) && Math.abs(n - targetNum) < 0.001;
          });
          if (!matchedCh) continue;
          const altPages = await adapter.getChapterPages(matchedCh.id, {
            dataSaver: settings.dataSaver,
          });
          if (altPages.length > 0) {
            setFirstPageReady(false);
            setFailedPages({});
            setPages(altPages);
            setError(null);
            setLoadedFromOffline(false);
            setFailoverSourceName(ext.name);
            notify(`Loaded Ch. ${currentChapter.number} via ${ext.name} failover.`, 'success');
            return;
          }
        } catch {
          // Try next extension
        }
      }
      notify(`Could not find Ch. ${currentChapter.number} on another enabled source.`, 'error');
    } finally {
      setFailoverLoading(false);
    }
  }, [currentChapter, failoverLoading, extensions, series, settings.dataSaver, notify]);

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

  // Smooth rAF-throttled scroll tracker for Long Strip & Long Strip (Gaps) — 0 React re-renders per frame
  const syncScrollVisuals = useCallback((pct: number, explicitPageIdx?: number) => {
    const clamped = Math.min(1, Math.max(0, pct));
    scrollProgressRef.current = clamped;

    const trackH =
      sideRailRectRef.current?.height || sideTrackRef.current?.clientHeight || 296;
    const travel = Math.max(1, trackH - SIDE_EDGE_INSET * 2);
    const thumbTopPx = SIDE_TRACK_PAD + clamped * travel;
    const thumbCenterY = thumbTopPx + SIDE_THUMB_HALF;
    const fillSpan = Math.max(1, trackH - SIDE_TRACK_PAD * 2);
    const fillScale =
      clamped <= 0.001 ? 0 : Math.min(1, Math.max(0, (thumbCenterY - SIDE_TRACK_PAD) / fillSpan));

    if (sideFillRef.current) {
      sideFillRef.current.style.transform = `scaleY(${fillScale.toFixed(4)})`;
    }
    if (sideThumbRef.current) {
      sideThumbRef.current.style.transform = `translate3d(0, ${thumbTopPx.toFixed(2)}px, 0)`;
    }
    if (sideBubbleRef.current) {
      sideBubbleRef.current.style.transform = `translate3d(0, ${thumbCenterY.toFixed(2)}px, 0)`;
    }

    const total = pagesCountRef.current;
    if (total > 0) {
      const displayIdx =
        explicitPageIdx !== undefined
          ? Math.min(total - 1, Math.max(0, explicitPageIdx))
          : total > 1
            ? Math.min(total - 1, Math.max(0, Math.round(clamped * (total - 1))))
            : 0;
      const pageLabel = String(displayIdx + 1);
      if (sideCalloutPageRef.current && sideCalloutPageRef.current.textContent !== pageLabel) {
        sideCalloutPageRef.current.textContent = pageLabel;
      }
      const pctLabel = `${Math.round(clamped * 100)}%`;
      if (sideCalloutPctRef.current && sideCalloutPctRef.current.textContent !== pctLabel) {
        sideCalloutPctRef.current.textContent = pctLabel;
      }
      const compactLabel = `${displayIdx + 1}/${total}`;
      if (sideFooterPageRef.current && sideFooterPageRef.current.textContent !== compactLabel) {
        sideFooterPageRef.current.textContent = compactLabel;
      }
    }
  }, []);

  // Keep side scrubber GPU transforms synced immediately when HUD mounts, chapter finishes loading, or viewport resizes
  useLayoutEffect(() => {
    if (loading || !isStripMode || pages.length <= 1 || (!hudVisible && !sideScrubbing)) return;
    syncScrollVisuals(scrollProgressRef.current, currentPageRef.current);
    const onResize = () => {
      sideRailRectRef.current = null;
      scrubMaxScrollRef.current = 0;
      syncScrollVisuals(scrollProgressRef.current, currentPageRef.current);
    };
    window.addEventListener('resize', onResize, {passive: true});
    return () => window.removeEventListener('resize', onResize);
  }, [loading, isStripMode, pages.length, hudVisible, sideScrubbing, syncScrollVisuals]);

  const syncScrollMetrics = useCallback(() => {
    const container = stripContainerRef.current;
    if (!container || !pages.length) return;
    if (isSideScrubbingRef.current || performance.now() < scrubLockUntilRef.current) return;

    const maxScroll = Math.max(1, container.scrollHeight - container.clientHeight);
    const pct = Math.min(1, Math.max(0, container.scrollTop / maxScroll));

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
    syncScrollVisuals(pct, matchedIdx);
    setCurrentPage((prev) => (prev === matchedIdx ? prev : matchedIdx));
  }, [pages.length, syncScrollVisuals]);

  const handleStripScroll = useCallback(() => {
    lastStripScrollAtRef.current = Date.now();
    if (isSideScrubbingRef.current || performance.now() < scrubLockUntilRef.current) return;
    if (scrollRafRef.current) return;
    scrollRafRef.current = requestAnimationFrame(() => {
      scrollRafRef.current = null;
      syncScrollMetrics();
    });
  }, [syncScrollMetrics]);

  // Smooth subpixel-accurate rAF auto-scroll for Long Strip modes (1x up to 6x at native 60-144Hz)
  useEffect(() => {
    if (!isStripMode || autoScrollSpeed === 0 || loading) return;
    let frameId = 0;
    let lastTs = performance.now();
    let subpixelAccum = 0;
    const pixelsPerSecond = AUTO_SCROLL_PX_PER_SEC[autoScrollSpeed];

    const tick = (now: number) => {
      const dt = Math.min(0.05, Math.max(0, (now - lastTs) / 1000));
      lastTs = now;
      const container = stripContainerRef.current;
      if (container) {
        const maxScroll = container.scrollHeight - container.clientHeight;
        if (container.scrollTop >= maxScroll - 2) {
          setAutoScrollSpeed(0);
          return;
        }
        subpixelAccum += pixelsPerSecond * dt;
        const step = Math.trunc(subpixelAccum);
        if (step >= 1) {
          container.scrollTop += step;
          subpixelAccum -= step;
        }
      }
      frameId = requestAnimationFrame(tick);
    };

    frameId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frameId);
  }, [isStripMode, autoScrollSpeed, loading]);

  // Scroll to initialPage ONCE on initial chapter open in strip modes (never snaps user back later)
  useEffect(() => {
    if (
      isStripMode &&
      !loading &&
      initialPage > 0 &&
      currentChapterId === initialChapterId &&
      initialScrollAppliedRef.current !== currentChapterId
    ) {
      const target = pageRefs.current[initialPage];
      if (target) {
        initialScrollAppliedRef.current = currentChapterId;
        target.scrollIntoView({behavior: 'auto', block: 'start'});
        syncScrollMetrics();
      }
    }
  }, [isStripMode, loading, initialPage, currentChapterId, initialChapterId, syncScrollMetrics]);

  // Auto-scroll active chapter into view when Chapters sheet opens
  useEffect(() => {
    if (!chapterListOpen || drawerTab !== 'chapters') return;
    const id = window.setTimeout(() => {
      activeChapterRowRef.current?.scrollIntoView({block: 'center', behavior: 'smooth'});
    }, 90);
    return () => window.clearTimeout(id);
  }, [chapterListOpen, drawerTab]);

  // Butter-smooth rAF vertical side scrubber — ZERO React setState calls during drag for locked 120fps
  const flushSideRailScrub = useCallback(() => {
    scrubRafRef.current = null;
    const ratio = scrubTargetRatioRef.current;
    const container = stripContainerRef.current;
    if (ratio === null || !container) return;

    const now = performance.now();
    if (scrubMaxScrollRef.current <= 0 || now - scrubMaxScrollAtRef.current > 300) {
      scrubMaxScrollRef.current = Math.max(0, container.scrollHeight - container.clientHeight);
      scrubMaxScrollAtRef.current = now;
    }
    container.scrollTop = ratio * scrubMaxScrollRef.current;

    const hapticStep = Math.round(ratio * 18);
    if (hapticStep !== lastScrubHapticStepRef.current) {
      lastScrubHapticStepRef.current = hapticStep;
      triggerFeedback('scrub');
    }
  }, []);

  const scheduleSideRailPointer = useCallback(
    (clientY: number) => {
      const rect = sideRailRectRef.current ?? sideTrackRef.current?.getBoundingClientRect();
      if (!rect) return;
      const usableTop = rect.top + SIDE_EDGE_INSET;
      const usableSpan = Math.max(1, rect.height - SIDE_EDGE_INSET * 2);
      const ratio = Math.min(1, Math.max(0, (clientY - usableTop) / usableSpan));
      scrubTargetRatioRef.current = ratio;
      // Immediate pure-GPU thumb, fill & direct-DOM callout tracking locked 1:1 to finger center
      syncScrollVisuals(ratio);
      if (!scrubRafRef.current) {
        scrubRafRef.current = requestAnimationFrame(flushSideRailScrub);
      }
    },
    [flushSideRailScrub, syncScrollVisuals],
  );

  const recordUndoPosition = useCallback((fromPage: number, toPage: number) => {
    if (Math.abs(toPage - fromPage) < 5) return;
    setUndoJumpPage(fromPage);
    if (undoJumpTimerRef.current) {
      window.clearTimeout(undoJumpTimerRef.current);
    }
    undoJumpTimerRef.current = window.setTimeout(() => {
      setUndoJumpPage(null);
      undoJumpTimerRef.current = null;
    }, 6500);
  }, []);

  const jumpToStripPage = useCallback(
    (targetIdx: number, recordUndo = true) => {
      if (pages.length === 0) return;
      const clamped = Math.min(pages.length - 1, Math.max(0, targetIdx));
      if (recordUndo) {
        recordUndoPosition(currentPage, clamped);
      }
      setAutoScrollSpeed(0);
      setCurrentPage(clamped);

      const container = stripContainerRef.current;
      const targetEl = pageRefs.current[clamped];
      if (container && targetEl) {
        const maxScroll = Math.max(1, container.scrollHeight - container.clientHeight);
        const targetTop = Math.min(maxScroll, Math.max(0, targetEl.offsetTop));
        const nextPct = Math.min(1, Math.max(0, targetTop / maxScroll));
        scrubLockUntilRef.current = performance.now() + 280;
        syncScrollVisuals(nextPct, clamped);
        container.scrollTo({top: targetTop, behavior: 'smooth'});
      } else if (targetEl) {
        targetEl.scrollIntoView({behavior: 'smooth', block: 'start'});
      } else if (container) {
        const ratio = pages.length > 1 ? clamped / (pages.length - 1) : 0;
        const maxScroll = Math.max(0, container.scrollHeight - container.clientHeight);
        syncScrollVisuals(ratio, clamped);
        container.scrollTo({top: ratio * maxScroll, behavior: 'smooth'});
      }
      triggerFeedback('tap');
    },
    [pages.length, currentPage, recordUndoPosition, syncScrollVisuals],
  );

  const handleSideRailPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    const track = sideTrackRef.current;
    if (track) {
      sideRailRectRef.current = track.getBoundingClientRect();
    }
    const container = stripContainerRef.current;
    if (container) {
      scrubMaxScrollRef.current = Math.max(0, container.scrollHeight - container.clientHeight);
      scrubMaxScrollAtRef.current = performance.now();
    }
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Ignore synthetic events without pointer capture
    }
    scrubStartPageRef.current = currentPageRef.current;
    isSideScrubbingRef.current = true;
    lastScrubHapticStepRef.current = -1;
    setAutoScrollSpeed(0);
    setSideScrubbing(true);
    scheduleSideRailPointer(e.clientY);
  };

  const handleSideRailKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (pages.length <= 1) return;
    if (e.key === 'ArrowDown' || e.key === 'PageDown') {
      e.preventDefault();
      jumpToStripPage(currentPage + 1, false);
    } else if (e.key === 'ArrowUp' || e.key === 'PageUp') {
      e.preventDefault();
      jumpToStripPage(currentPage - 1, false);
    } else if (e.key === 'Home') {
      e.preventDefault();
      jumpToStripPage(0, false);
    } else if (e.key === 'End') {
      e.preventDefault();
      jumpToStripPage(pages.length - 1, false);
    }
  };

  const handleSideRailPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isSideScrubbingRef.current) return;
    e.preventDefault();
    e.stopPropagation();
    scheduleSideRailPointer(e.clientY);
  };

  const handleSideRailPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isSideScrubbingRef.current) return;
    e.preventDefault();
    e.stopPropagation();
    try {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    } catch {
      // Ignore release errors
    }
    if (scrubRafRef.current) {
      cancelAnimationFrame(scrubRafRef.current);
      flushSideRailScrub();
    }
    const finalRatio = scrubTargetRatioRef.current;
    if (finalRatio !== null && pages.length > 1) {
      const landedPage = Math.min(
        pages.length - 1,
        Math.max(0, Math.round(finalRatio * (pages.length - 1))),
      );
      setCurrentPage(landedPage);
      syncScrollVisuals(finalRatio, landedPage);
      recordUndoPosition(scrubStartPageRef.current, landedPage);
    }
    isSideScrubbingRef.current = false;
    sideRailRectRef.current = null;
    scrubMaxScrollRef.current = 0;
    // Lock out trailing scroll events & lazy-image layout shifts for 320ms so slider never snaps back
    scrubLockUntilRef.current = performance.now() + 320;
    setSideScrubbing(false);
  };

  const switchChapter = useCallback(
    (nextIndex: number) => {
      const target = orderedChapters[nextIndex];
      if (!target) return;
      flushSessionStats();

      setAutoScrollSpeed(0);
      setUndoJumpPage(null);
      if (undoJumpTimerRef.current) {
        window.clearTimeout(undoJumpTimerRef.current);
        undoJumpTimerRef.current = null;
      }
      setCurrentChapterId(target.id);
      setCurrentPage(0);
      scrollProgressRef.current = 0;
      syncScrollVisuals(0, 0);
      setZoom(1);
      setPan({x: 0, y: 0});
      if (stripContainerRef.current) {
        stripContainerRef.current.scrollTop = 0;
      }
      notifyNativeChapterCompleted();
    },
    [orderedChapters, flushSessionStats, syncScrollVisuals],
  );

  // Determine whether the current page in Paged RTL/LTR can pair with the next page in Dual-Page Spread mode
  const isDualPairActive = useMemo(() => {
    if (isStripMode || !proPrefs.dualPageMode) return false;
    if (currentPage >= pages.length - 1) return false;
    if (widePages[currentPage] || widePages[currentPage + 1]) return false;
    return true;
  }, [isStripMode, proPrefs.dualPageMode, currentPage, pages.length, widePages]);

  const resetPagedScrollPosition = useCallback(() => {
    if (pagedStageRef.current) {
      pagedStageRef.current.scrollTop = 0;
      pagedStageRef.current.scrollLeft = 0;
    }
  }, []);

  const goNextPage = useCallback(() => {
    const step = isDualPairActive ? 2 : 1;
    if (currentPage + step < pages.length) {
      setCurrentPage((p) => Math.min(pages.length - 1, p + step));
      setZoom(1);
      setPan({x: 0, y: 0});
      resetPagedScrollPosition();
      triggerFeedback('tap');
    } else if (currentPage < pages.length - 1 && step > 1) {
      setCurrentPage(pages.length - 1);
      setZoom(1);
      setPan({x: 0, y: 0});
      resetPagedScrollPosition();
      triggerFeedback('tap');
    } else if (currentChapterIndex < orderedChapters.length - 1) {
      switchChapter(currentChapterIndex + 1);
    }
  }, [
    isDualPairActive,
    currentPage,
    pages.length,
    currentChapterIndex,
    orderedChapters.length,
    switchChapter,
    resetPagedScrollPosition,
  ]);

  const goPrevPage = useCallback(() => {
    if (currentPage > 0) {
      const step = !isStripMode && proPrefs.dualPageMode && currentPage >= 2 && !widePages[currentPage - 1] && !widePages[currentPage - 2] ? 2 : 1;
      setCurrentPage((p) => Math.max(0, p - step));
      setZoom(1);
      setPan({x: 0, y: 0});
      resetPagedScrollPosition();
      triggerFeedback('tap');
    } else if (currentChapterIndex > 0) {
      switchChapter(currentChapterIndex - 1);
    }
  }, [currentPage, isStripMode, proPrefs.dualPageMode, widePages, currentChapterIndex, switchChapter, resetPagedScrollPosition]);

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

  // Keyboard navigation + smooth held ArrowUp / ArrowDown continuous scroll in Long Strip
  useEffect(() => {
    let heldDir = 0; // -1 up, 1 down
    let arrowRaf = 0;
    let lastArrowTs = 0;

    const arrowLoop = (now: number) => {
      if (heldDir === 0) return;
      const dt = Math.min(0.05, (now - lastArrowTs) / 1000);
      lastArrowTs = now;
      if (stripContainerRef.current) {
        stripContainerRef.current.scrollTop += heldDir * 640 * dt;
      }
      arrowRaf = requestAnimationFrame(arrowLoop);
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (titleMenuOpen) setTitleMenuOpen(false);
        else if (activeGuide) setActiveGuide(null);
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
        } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
          e.preventDefault();
          const dir = e.key === 'ArrowDown' ? 1 : -1;
          if (heldDir !== dir) {
            heldDir = dir;
            lastArrowTs = performance.now();
            if (!arrowRaf) arrowRaf = requestAnimationFrame(arrowLoop);
          }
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

    const onKeyUp = (e: KeyboardEvent) => {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        heldDir = 0;
        if (arrowRaf) {
          cancelAnimationFrame(arrowRaf);
          arrowRaf = 0;
        }
      }
    };

    const onVolumeKey = (ev: Event) => {
      const detail = (ev as CustomEvent<'next' | 'prev'>).detail;
      if (isStripMode) {
        if (stripContainerRef.current) {
          stripContainerRef.current.scrollBy({
            top: stripContainerRef.current.clientHeight * (detail === 'next' ? 0.72 : -0.72),
            behavior: 'smooth',
          });
        }
        return;
      }
      if (detail === 'next') goNextPage();
      else if (detail === 'prev') goPrevPage();
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('mudai-volume-key', onVolumeKey);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('mudai-volume-key', onVolumeKey);
      if (arrowRaf) cancelAnimationFrame(arrowRaf);
    };
  }, [
    isStripMode,
    mode,
    titleMenuOpen,
    activeGuide,
    settingsOpen,
    chapterListOpen,
    onClose,
    adjustZoom,
    resetZoom,
    goNextPage,
    goPrevPage,
  ]);

  // True fullscreen immersive mode on mount/unmount (hides battery/clock/nav bar while reading)
  useEffect(() => {
    const nativeBridge = (
      window as unknown as {
        MudaiNative?: {
          setReaderActive?: (active: boolean) => void;
          setReaderHudVisible?: (visible: boolean) => void;
        };
      }
    ).MudaiNative;
    nativeBridge?.setReaderActive?.(true);
    return () => {
      nativeBridge?.setReaderHudVisible?.(false);
      nativeBridge?.setReaderActive?.(false);
    };
  }, []);

  // Reveal Android status & navigation bars ONLY when user taps the middle (HUD or modal open)
  useEffect(() => {
    const nativeBridge = (
      window as unknown as {
        MudaiNative?: {setReaderHudVisible?: (visible: boolean) => void};
      }
    ).MudaiNative;
    nativeBridge?.setReaderHudVisible?.(Boolean(hudVisible || settingsOpen || chapterListOpen));
  }, [hudVisible, settingsOpen, chapterListOpen]);

  // Double tap & tap zones (with scroll-stop tap guard + swipe suppression)
  const handleStageClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (didSwipeRef.current) {
      didSwipeRef.current = false;
      return;
    }
    if (isStripMode && touchHaltedScrollRef.current) {
      touchHaltedScrollRef.current = false;
      return;
    }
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

  // Pinch-to-zoom on touchscreens + Scroll-stop tap guard
  const handleTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    if (autoScrollSpeed > 0) setAutoScrollSpeed(0);
    // If long-strip was actively momentum scrolling within the last 140ms, this touch is stopping scroll!
    touchHaltedScrollRef.current = isStripMode && Date.now() - lastStripScrollAtRef.current < 140;
    if (e.touches.length === 2) {
      const dx = e.touches[0].clientX - e.touches[1].clientX;
      const dy = e.touches[0].clientY - e.touches[1].clientY;
      pinchStartRef.current = {dist: Math.hypot(dx, dy), baseZoom: zoom};
      swipePointerRef.current = null;
      setSwipeOffsetX(0);
      setSwipeDragging(false);
      touchStartRef.current = null;
      return;
    }
    if (e.touches.length === 1 && isStripMode) {
      const t = e.touches[0];
      touchStartRef.current = {x: t.clientX, y: t.clientY, time: Date.now()};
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
    }
  };

  const handleTouchEnd = () => {
    pinchStartRef.current = null;
    touchStartRef.current = null;
  };

  // Unified bidirectional Pointer Swipe (Left & Right on Mobile Touch + Desktop Mouse) & Zoom Pan
  const canNavigateForSwipeDelta = useCallback(
    (dx: number): boolean => {
      const isSwipingLeft = dx < 0;
      const intendsNext = mode === 'rtl' ? !isSwipingLeft : isSwipingLeft;
      if (intendsNext) {
        return currentPage < pages.length - 1 || (currentChapterIndex >= 0 && currentChapterIndex < orderedChapters.length - 1);
      }
      return currentPage > 0 || currentChapterIndex > 0;
    },
    [mode, currentPage, pages.length, currentChapterIndex, orderedChapters.length],
  );

  const handlePagedPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (isStripMode) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    activePointersRef.current.add(e.pointerId);
    if (activePointersRef.current.size > 1) {
      // Multi-touch pinch in progress; cancel single-pointer swipe/pan
      swipePointerRef.current = null;
      dragStartRef.current = null;
      setSwipeOffsetX(0);
      setSwipeDragging(false);
      return;
    }

    if (zoom > 1.05) {
      dragStartRef.current = {x: e.clientX, y: e.clientY, baseX: pan.x, baseY: pan.y};
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        // Ignore capture failure
      }
      return;
    }

    swipePointerRef.current = {
      pointerId: e.pointerId,
      x: e.clientX,
      y: e.clientY,
      time: Date.now(),
      lockedAxis: 'none',
    };
  };

  const handlePagedPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (isStripMode || activePointersRef.current.size > 1) return;

    // Pan when zoomed in
    if (dragStartRef.current && zoom > 1.05) {
      const stage = pagedStageRef.current;
      const maxX = Math.max(240, (zoom - 1) * (stage?.clientWidth ?? 600) * 0.68);
      const maxY = Math.max(240, (zoom - 1) * (stage?.clientHeight ?? 800) * 0.68);
      const dx = e.clientX - dragStartRef.current.x;
      const dy = e.clientY - dragStartRef.current.y;
      if (Math.abs(dx) > 6 || Math.abs(dy) > 6) {
        didSwipeRef.current = true;
      }
      const nx = Math.max(-maxX, Math.min(maxX, dragStartRef.current.baseX + dx));
      const ny = Math.max(-maxY, Math.min(maxY, dragStartRef.current.baseY + dy));
      setPan({x: nx, y: ny});
      return;
    }

    const swipe = swipePointerRef.current;
    if (!swipe || swipe.pointerId !== e.pointerId || zoom > 1.05) return;

    const dx = e.clientX - swipe.x;
    const dy = e.clientY - swipe.y;

    if (swipe.lockedAxis === 'none') {
      if (Math.abs(dx) > 10 && Math.abs(dx) > Math.abs(dy) * 1.15) {
        swipe.lockedAxis = 'x';
        setSwipeDragging(true);
        try {
          e.currentTarget.setPointerCapture(e.pointerId);
        } catch {
          // Ignore capture failure
        }
      } else if (Math.abs(dy) > 14 && Math.abs(dy) > Math.abs(dx) * 1.2) {
        swipe.lockedAxis = 'y';
        return;
      } else {
        return;
      }
    }

    if (swipe.lockedAxis === 'x') {
      const canTurn = canNavigateForSwipeDelta(dx);
      const visualOffset = canTurn
        ? Math.max(-140, Math.min(140, dx * 0.62))
        : Math.max(-42, Math.min(42, dx * 0.22));
      setSwipeOffsetX(visualOffset);
    }
  };

  const handlePagedPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    activePointersRef.current.delete(e.pointerId);
    if (dragStartRef.current) {
      dragStartRef.current = null;
      if (didSwipeRef.current) {
        window.setTimeout(() => {
          didSwipeRef.current = false;
        }, 80);
      }
      return;
    }

    const swipe = swipePointerRef.current;
    if (!swipe || swipe.pointerId !== e.pointerId) return;
    swipePointerRef.current = null;
    setSwipeDragging(false);

    const dx = e.clientX - swipe.x;
    const dy = e.clientY - swipe.y;
    const dt = Date.now() - swipe.time;
    setSwipeOffsetX(0);

    const isHorizontalGesture =
      swipe.lockedAxis === 'x' || (Math.abs(dx) > 36 && Math.abs(dx) > Math.abs(dy) * 1.15);
    const passesThreshold =
      Math.abs(dx) >= 36 || (Math.abs(dx) >= 22 && dt < 240);

    if (isHorizontalGesture && passesThreshold) {
      didSwipeRef.current = true;
      window.setTimeout(() => {
        didSwipeRef.current = false;
      }, 90);
      if (dx < 0) {
        // Swiped Right -> Left
        if (mode === 'rtl') goPrevPage();
        else goNextPage();
      } else {
        // Swiped Left -> Right
        if (mode === 'rtl') goNextPage();
        else goPrevPage();
      }
    } else if (swipe.lockedAxis === 'x' && Math.abs(dx) > 12) {
      // Prevent tiny aborted drag from firing a tap-zone click
      didSwipeRef.current = true;
      window.setTimeout(() => {
        didSwipeRef.current = false;
      }, 80);
    }
  };

  const handlePagedPointerCancel = (e: React.PointerEvent<HTMLDivElement>) => {
    activePointersRef.current.delete(e.pointerId);
    swipePointerRef.current = null;
    dragStartRef.current = null;
    setSwipeOffsetX(0);
    setSwipeDragging(false);
  };

  const handleScrub = useCallback(
    (nextPage: number) => {
      const clamped = Math.min(Math.max(0, pages.length - 1), Math.max(0, nextPage));
      if (clamped === currentPage) return;
      setCurrentPage(clamped);
      if (zoomRef.current > 1.01) {
        setZoom(1);
        setPan({x: 0, y: 0});
      }
    },
    [currentPage, pages.length],
  );

  const hasPrevChapter = currentChapterIndex > 0;
  const hasNextChapter = currentChapterIndex >= 0 && currentChapterIndex < orderedChapters.length - 1;
  const isChapterOffline = currentChapter ? Boolean(offlineChapters[currentChapter.id]) : false;

  const pagePct = useMemo(() => {
    if (pages.length <= 1) return 100;
    return Math.round((currentPage / (pages.length - 1)) * 100);
  }, [pages.length, currentPage]);

  const displayedDrawerChapters = useMemo(() => {
    const base = chapterListDesc ? [...orderedChapters].reverse() : orderedChapters;
    const q = chapterSearch.trim().toLowerCase();
    if (!q) return base;
    return base.filter(
      (ch) =>
        ch.number.toLowerCase().includes(q) ||
        (ch.title && ch.title.toLowerCase().includes(q)) ||
        (ch.scanlator && ch.scanlator.toLowerCase().includes(q)),
    );
  }, [orderedChapters, chapterListDesc, chapterSearch]);

  // Page-only CSS filter (never affects HUD, buttons, or chapter transition cards!)
  const pageFilterCss = useMemo(
    () =>
      buildPageFilterCss({
        ...proPrefs,
        brightness: comfort.brightness,
      }),
    [proPrefs, comfort.brightness],
  );
  const canvasBgClass = useMemo(() => getCanvasBgClass(proPrefs.canvasBg), [proPrefs.canvasBg]);

  // Live remaining chapter reading time ETA
  const remainingEtaLabel = useMemo(() => {
    if (!proPrefs.showReadingEta || pages.length <= 1) return '';
    const remainingPages = Math.max(0, pages.length - 1 - currentPage);
    if (remainingPages === 0) return 'Last pg';
    const sec = Math.round(remainingPages * paceSecPerPage);
    if (sec < 50) return '<1m left';
    return `~${Math.max(1, Math.round(sec / 60))}m left`;
  }, [proPrefs.showReadingEta, pages.length, currentPage, paceSecPerPage]);

  const isCurrentPagePinned = useMemo(
    () =>
      Boolean(
        currentChapter &&
          momentPins.some(
            (p) => p.chapterId === currentChapter.id && p.pageIndex === currentPage,
          ),
      ),
    [currentChapter, momentPins, currentPage],
  );

  const handleTogglePinCurrentPage = useCallback(() => {
    if (!currentChapter) return;
    const existing = momentPins.find(
      (p) => p.chapterId === currentChapter.id && p.pageIndex === currentPage,
    );
    if (existing) {
      const next = removePageMoment(series.id, existing.id);
      setMomentPins(next);
      notify(`Removed pin on Ch. ${currentChapter.number} · Pg ${currentPage + 1}.`);
    } else {
      addPageMoment({
        seriesId: series.id,
        chapterId: currentChapter.id,
        chapterNumber: currentChapter.number,
        pageIndex: currentPage,
      });
      setMomentPins(getPageMoments(series.id));
      notify(`Pinned Ch. ${currentChapter.number} · Pg ${currentPage + 1} to Moments.`, 'success');
    }
  }, [currentChapter, momentPins, currentPage, series.id, notify]);

  const handleJumpToPin = useCallback(
    (pin: PageMomentPin) => {
      const targetIdx = orderedChapters.findIndex((c) => c.id === pin.chapterId);
      setChapterListOpen(false);
      if (targetIdx >= 0 && pin.chapterId !== currentChapter?.id) {
        switchChapter(targetIdx);
        window.setTimeout(() => {
          setCurrentPage(pin.pageIndex);
          const el = pageRefs.current[pin.pageIndex];
          if (el) el.scrollIntoView({behavior: 'smooth', block: 'start'});
        }, 420);
      } else {
        setCurrentPage(pin.pageIndex);
        const el = pageRefs.current[pin.pageIndex];
        if (el) el.scrollIntoView({behavior: 'smooth', block: 'start'});
      }
    },
    [orderedChapters, currentChapter?.id, switchChapter],
  );

  const effectiveStripGapPx =
    mode === 'long_strip_gap' ? Math.max(16, proPrefs.pageGapPx || 20) : proPrefs.pageGapPx;

  return (
    <div
      className={`relative h-full w-full flex flex-col ${canvasBgClass} text-[#F5F7FA] select-none overflow-hidden transition-colors duration-200`}
    >
      {/* Top Auto-Hiding Full-Width Edge-to-Edge Apple Liquid Glass HUD */}
      <header
        className={`mudai-dock-top absolute -top-[2px] -left-[2px] -right-[2px] z-30 rounded-none pt-safe-bleed transition-[transform,opacity] duration-200 ease-out ${
          hudVisible
            ? 'translate-y-0 opacity-100 pointer-events-auto'
            : '-translate-y-[calc(100%+4px)] opacity-0 pointer-events-none'
        }`}
      >
        <div className="mx-auto flex min-h-[60px] sm:min-h-[62px] w-full max-w-6xl items-center justify-between gap-1.5 sm:gap-2 px-2.5 sm:px-5 py-1.5 overflow-hidden">
          <div className="flex min-w-0 flex-1 items-center gap-1 sm:gap-2">
            <button
              type="button"
              onClick={onClose}
              aria-label="Exit reader"
              className="liquid-hud-btn flex h-11 w-11 items-center justify-center rounded-full text-[#F5F7FA] shrink-0"
            >
              <ArrowLeft className="h-5 w-5" />
            </button>

            <button
              type="button"
              {...readerTitleLongPress.bind}
              onClick={() => {
                if (readerTitleLongPress.consumeLongPress()) return;
                setDrawerTab('chapters');
                setChapterListOpen(true);
              }}
              aria-label="Open chapter list (hold to copy title)"
              className="liquid-hud-btn liquid-reader-title-btn min-w-0 flex-1 max-w-full rounded-2xl px-3 py-1.5 text-left group"
            >
              <h2 className="liquid-title-glow liquid-btn-glow truncate text-[13.5px] sm:text-[14.5px] font-semibold tracking-[-0.01em] text-white leading-snug">
                {getDisplayTitle(series, settings.preferEnglishTitles)}
              </h2>
              <p className="flex items-center gap-1.5 text-[11px] sm:text-xs text-[#A1A1AA] leading-tight mt-0.5">
                <span className="font-mono tabular-nums font-medium text-[#E4E4E7] shrink-0">
                  Ch. {currentChapter?.number}
                </span>
                {incognito && (
                  <span className="inline-flex items-center gap-0.5 text-[#E4E4E7] shrink-0">
                    · <EyeOff className="h-3 w-3" />
                  </span>
                )}
                {failoverSourceName && (
                  <span className="hidden md:inline text-[#E4E4E7] shrink-0">
                    · {failoverSourceName}
                  </span>
                )}
                {loadedFromOffline || isChapterOffline ? (
                  <span className="text-[#D4D4D8] shrink-0">· Offline</span>
                ) : null}
                {bgDownloadingNum ? (
                  <span className="inline-flex items-center gap-1 text-[#A1A1AA] shrink-0">
                    <Download className="h-3 w-3 animate-pulse" />
                    <span>Ch. {bgDownloadingNum}</span>
                  </span>
                ) : null}
                <ChevronDown className="h-3.5 w-3.5 shrink-0 text-[#8E93A6] group-hover:text-white transition-colors" />
              </p>
            </button>
          </div>

          <div className="flex items-center gap-0.5 sm:gap-1 shrink-0">
            <div className="hidden lg:flex items-center mr-1">
              <LiquidSegmentedControl
                variant="pill"
                size="sm"
                layoutId="reader-hud-mode-lens"
                ariaLabel="Reading mode"
                value={mode}
                onChange={(val) => handleSwitchMode(val, false, false)}
                options={[
                  {value: 'long_strip', label: 'Strip'},
                  {value: 'long_strip_gap', label: 'Strip + Gap'},
                  {value: 'rtl', label: 'RTL'},
                  {value: 'ltr', label: 'LTR'},
                ]}
              />
            </div>

            <button
              type="button"
              onClick={handleTogglePinCurrentPage}
              aria-label={isCurrentPagePinned ? 'Remove page pin' : 'Pin this page moment'}
              title={isCurrentPagePinned ? 'Unpin page moment' : 'Pin this page moment'}
              className={`liquid-hud-btn flex h-11 w-11 sm:h-10 sm:w-10 items-center justify-center rounded-full ${
                isCurrentPagePinned
                  ? 'liquid-hud-btn-active'
                  : 'text-[#D4D4D8] hover:text-white'
              }`}
            >
              <Bookmark className={`h-4.5 w-4.5 sm:h-4 sm:w-4 ${isCurrentPagePinned ? 'fill-current' : ''}`} />
            </button>

            <button
              type="button"
              onClick={() => void toggleFavorite(series)}
              aria-label={isFavorited ? 'Remove from favorites' : 'Save to favorites'}
              className={`liquid-hud-btn hidden sm:flex h-10 w-10 items-center justify-center rounded-full ${
                isFavorited
                  ? 'liquid-hud-btn-active'
                  : 'text-[#D4D4D8] hover:text-white'
              }`}
            >
              <Heart className={`h-4 w-4 ${isFavorited ? 'fill-current' : ''}`} />
            </button>

            <button
              type="button"
              onClick={() => setSettingsOpen((v) => !v)}
              aria-label="Reader display settings"
              className={`liquid-hud-btn flex h-11 w-11 sm:h-10 sm:w-10 items-center justify-center rounded-full ${
                settingsOpen
                  ? 'liquid-hud-btn-active'
                  : 'text-[#F4F4F5] hover:text-white'
              }`}
            >
              <SlidersHorizontal className="h-4.5 w-4.5 sm:h-4 sm:w-4" />
            </button>
          </div>
        </div>
      </header>

      {/* Main Reader Viewport */}
      {loading ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-4 px-6 text-center select-none">
          <div className="mudai-book-loader-emblem mudai-book-loader-pulse flex h-16 w-16 items-center justify-center rounded-2xl">
            <BookOpen className="h-7 w-7 text-white drop-shadow-[0_0_12px_rgba(224,231,255,0.65)]" />
          </div>
          <div className="space-y-1">
            <p className="liquid-title-glow text-sm font-semibold tracking-tight text-white">
              Loading Chapter {currentChapter?.number ?? ''}
            </p>
            <p className="font-mono text-[11px] text-[#94A3B8]">
              Preparing high-resolution pages...
            </p>
          </div>
        </div>
      ) : error ? (
        <div className="flex flex-1 flex-col items-center justify-center p-6 text-center">
          <p className="text-base font-semibold text-[#F5F7FA]">Could not load chapter</p>
          <p className="mt-1.5 max-w-sm text-sm text-[#94A3B8]">{error}</p>
          <div className="mt-5 flex flex-wrap items-center justify-center gap-2.5">
            <button
              type="button"
              onClick={() => setReloadNonce((n) => n + 1)}
              className="liquid-glass-accent inline-flex min-h-[44px] items-center gap-2 rounded-xl px-5 text-sm font-semibold text-white transition-all"
            >
              <RefreshCw className="h-4 w-4" />
              <span>Retry</span>
            </button>
            {series.sourceId !== 'local' && (
              <button
                type="button"
                disabled={failoverLoading}
                onClick={() => void handleTryAnotherSource()}
                className="liquid-glass-subtle inline-flex min-h-[44px] items-center gap-2 rounded-xl px-4 text-sm font-medium text-[#F4F4F5] disabled:opacity-50 transition-colors"
              >
                <Repeat className={`h-4 w-4 ${failoverLoading ? 'animate-spin' : ''}`} />
                <span>{failoverLoading ? 'Searching sources...' : 'Try Another Source'}</span>
              </button>
            )}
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
          {showStripBookLoader && (
            <div className="pointer-events-none absolute inset-0 z-20 flex flex-col items-center justify-center gap-4 px-6 text-center select-none">
              <div className="mudai-book-loader-emblem mudai-book-loader-pulse flex h-16 w-16 items-center justify-center rounded-2xl">
                <BookOpen className="h-7 w-7 text-white drop-shadow-[0_0_12px_rgba(224,231,255,0.65)]" />
              </div>
              <div className="space-y-1">
                <p className="liquid-title-glow text-sm font-semibold tracking-tight text-white">
                  Loading Chapter {currentChapter?.number ?? ''}
                </p>
                <p className="font-mono text-[11px] text-[#94A3B8]">
                  Rendering {pages.length} high-resolution {pages.length === 1 ? 'page' : 'pages'}...
                </p>
              </div>
            </div>
          )}

          <div className={`h-full w-full ${hudVisible ? 'mudai-reader-hud-mask' : ''}`}>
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
              overflowAnchor: 'auto',
            }}
            className={`h-full w-full overflow-y-auto overflow-x-auto ${canvasBgClass} overscroll-contain overscroll-x-contain no-scrollbar`}
          >
            <div
              className={`mx-auto flex flex-col items-center pt-0 pb-16 transition-opacity duration-200 ${
                showStripBookLoader ? 'opacity-0' : 'opacity-100'
              }`}
              style={{
                width: `${Math.round(100 * zoom)}%`,
                maxWidth: zoom === 1 ? '860px' : `${Math.round(860 * zoom)}px`,
                gap: `${effectiveStripGapPx}px`,
                paddingLeft: `${proPrefs.sidePaddingPx}px`,
                paddingRight: `${proPrefs.sidePaddingPx}px`,
              }}
            >
              {pages.map((src, idx) => {
                const isFailed = Boolean(failedPages[idx]);
                const retryKey = pageRetryNonce[idx] || 0;
                return (
                  <div
                    key={`${currentChapter?.id}_${idx}`}
                    data-page-index={idx}
                    ref={(el) => {
                      pageRefs.current[idx] = el;
                    }}
                    className={`w-full ${canvasBgClass} ${
                      effectiveStripGapPx > 0
                        ? 'overflow-hidden sm:rounded-lg ring-1 ring-white/6'
                        : ''
                    } ${
                      proPrefs.ambientGlow
                        ? 'shadow-[0_0_60px_rgba(255,255,255,0.07)]'
                        : ''
                    }`}
                  >
                    {isFailed ? (
                      <div
                        onClick={(e) => e.stopPropagation()}
                        className="flex min-h-[260px] flex-col items-center justify-center gap-3 border border-white/10 bg-white/[0.03] px-4 py-10 text-center"
                      >
                        <p className="font-mono text-xs text-[#A1A1AA]">
                          Page {idx + 1} failed to load
                        </p>
                        <button
                          type="button"
                          onClick={() => {
                            setFailedPages((prev) => ({...prev, [idx]: false}));
                            setPageRetryNonce((prev) => ({...prev, [idx]: (prev[idx] || 0) + 1}));
                          }}
                          className="liquid-glass-subtle inline-flex min-h-[40px] items-center gap-2 rounded-xl px-4 text-xs font-semibold text-white"
                        >
                          <RefreshCw className="h-3.5 w-3.5" />
                          <span>Retry Page {idx + 1}</span>
                        </button>
                      </div>
                    ) : (
                      <img
                        key={`${currentChapter?.id}_${idx}_r${retryKey}`}
                        src={
                          retryKey > 0
                            ? `${src}${src.includes('?') ? '&' : '?'}retry=${retryKey}`
                            : src
                        }
                        alt={`${series.title} Chapter ${currentChapter?.number} page ${idx + 1}`}
                        referrerPolicy="no-referrer"
                        loading={idx < 4 ? 'eager' : 'lazy'}
                        decoding="async"
                        draggable={false}
                        style={{filter: pageFilterCss}}
                        onLoad={() => setFirstPageReady(true)}
                        onError={() =>
                          setFailedPages((prev) => ({...prev, [idx]: true}))
                        }
                        className="mudai-hd-image block w-full h-auto select-none"
                      />
                    )}
                  </div>
                );
              })}

              {/* End-of-chapter 3D Liquid Glass transition card — only shown after pages actually render */}
              {firstPageReady && pages.length > 0 && (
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

                  <div className="flex flex-wrap items-center justify-center gap-3">
                    {hasPrevChapter && (
                      <button
                        type="button"
                        onClick={() => switchChapter(currentChapterIndex - 1)}
                        className="liquid-glass-subtle inline-flex min-h-[44px] items-center justify-center rounded-xl px-4 text-sm font-medium text-[#F5F7FA] transition-colors whitespace-nowrap"
                      >
                        Prev Chapter
                      </button>
                    )}
                    {hasNextChapter ? (
                      <button
                        type="button"
                        onClick={() => switchChapter(currentChapterIndex + 1)}
                        className="liquid-glass-accent inline-flex min-h-[44px] items-center justify-center rounded-xl px-5 text-sm font-semibold text-white transition-all active:scale-[0.98] whitespace-nowrap"
                      >
                        Next Chapter
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={onClose}
                        className="liquid-glass-accent inline-flex min-h-[44px] items-center justify-center rounded-xl px-5 text-sm font-semibold text-white transition-all active:scale-[0.98] whitespace-nowrap"
                      >
                        Finish Reading
                      </button>
                    )}
                  </div>
                </div>
              )}
            </div>
          </div>
          </div>

          {/* Ergonomic 120fps Liquid Glass Vertical Scrubber (0 React re-renders during drag, exact 1:1 finger center lock) */}
          <AnimatePresence>
            {pages.length > 1 && (hudVisible || sideScrubbing) && (
              <motion.div
                initial={{opacity: 0, x: 10}}
                animate={{opacity: 1, x: 0}}
                exit={{opacity: 0, x: 10}}
                transition={{duration: 0.16, ease: [0.16, 1, 0.3, 1]}}
                onClick={(e) => e.stopPropagation()}
                onTouchStart={(e) => e.stopPropagation()}
                onTouchMove={(e) => e.stopPropagation()}
                className="absolute right-1 sm:right-2.5 top-1/2 -translate-y-1/2 z-30 flex flex-col items-center select-none"
              >
                {/* Generous 56px centered thumb hit-zone wrapping the 22px ergonomic Liquid Glass rail */}
                <div
                  role="slider"
                  tabIndex={0}
                  aria-label="Fast vertical side scroll"
                  aria-orientation="vertical"
                  aria-valuemin={1}
                  aria-valuemax={pages.length}
                  aria-valuenow={currentPage + 1}
                  aria-valuetext={`Page ${currentPage + 1} of ${pages.length}`}
                  onPointerDown={handleSideRailPointerDown}
                  onPointerMove={handleSideRailPointerMove}
                  onPointerUp={handleSideRailPointerUp}
                  onPointerCancel={handleSideRailPointerUp}
                  onKeyDown={handleSideRailKeyDown}
                  className="relative flex h-[296px] sm:h-[344px] w-[56px] touch-none cursor-ns-resize items-center justify-center rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/40"
                >
                  {/* Fixed-width 22px precision channel assembly (exact 4px uniform symmetry on all sides) */}
                  <div ref={sideTrackRef} className="relative h-full w-[22px]">
                    {/* Gliding Page & Percentage Pill locked to exact vertical center of thumb (direct DOM text updates) */}
                    <div
                      ref={sideBubbleRef}
                      style={{transform: `translate3d(0, ${SIDE_EDGE_INSET}px, 0)`}}
                      className="pointer-events-none absolute top-0 right-[calc(100%+16px)] will-change-transform"
                    >
                      <div
                        className={`-translate-y-1/2 transition-[opacity,transform] duration-140 ease-out ${
                          sideScrubbing
                            ? 'opacity-100 scale-100 translate-x-0'
                            : 'opacity-0 scale-95 translate-x-1.5'
                        }`}
                      >
                        <div className="liquid-scrub-callout inline-flex items-center gap-1.5 rounded-full px-3.5 py-2 font-mono text-xs tabular-nums whitespace-nowrap">
                          <span ref={sideCalloutPageRef} className="font-semibold text-white">
                            {currentPage + 1}
                          </span>
                          <span className="text-white/40">/</span>
                          <span className="text-white/75">{pages.length}</span>
                          <span className="text-white/30">·</span>
                          <span
                            ref={sideCalloutPctRef}
                            className="text-[11px] font-medium text-white/70"
                          >
                            {Math.round(scrollProgressRef.current * 100)}%
                          </span>
                        </div>
                      </div>
                    </div>

                    {/* Crisp High-Contrast Crystal Channel & GPU scaleY Progress Stream */}
                    <div
                      className={`liquid-scroll-track absolute inset-0 overflow-hidden rounded-full ${
                        sideScrubbing ? 'liquid-scroll-track-active' : ''
                      }`}
                    >
                      <div
                        ref={sideFillRef}
                        className="liquid-prism-fill-vertical pointer-events-none absolute inset-x-[4px] top-[4px] bottom-[4px] origin-top rounded-full opacity-75 will-change-transform"
                        style={{transform: 'scaleY(0)'}}
                      />
                    </div>

                    {/* Tactile 14x56px Crystal Capsule Thumb with Micro-Grip (zero distortion, zero track overflow) */}
                    <div
                      ref={sideThumbRef}
                      style={{transform: `translate3d(0, ${SIDE_TRACK_PAD}px, 0)`}}
                      className="pointer-events-none absolute top-0 left-1/2 -ml-[7px] h-[56px] w-[14px] will-change-transform"
                    >
                      <span
                        className={`flex h-full w-full flex-col items-center justify-center gap-[3px] rounded-full transition-shadow duration-120 ease-out ${
                          sideScrubbing
                            ? 'liquid-scroll-thumb liquid-scroll-thumb-active'
                            : 'liquid-scroll-thumb'
                        }`}
                      >
                        <span className="h-[1.5px] w-[6px] rounded-full bg-black/35" />
                        <span className="h-[1.5px] w-[6px] rounded-full bg-black/35" />
                        <span className="h-[1.5px] w-[6px] rounded-full bg-black/35" />
                      </span>
                    </div>
                  </div>
                </div>

                {/* Below-Rail Practical Slot: One-Tap Undo Pill after big jump, or compact live page counter */}
                <AnimatePresence mode="wait">
                  {undoJumpPage !== null && !sideScrubbing ? (
                    <motion.button
                      key="undo-jump"
                      type="button"
                      initial={{opacity: 0, y: -4, scale: 0.94}}
                      animate={{opacity: 1, y: 0, scale: 1}}
                      exit={{opacity: 0, y: -4, scale: 0.94}}
                      transition={{duration: 0.15, ease: [0.16, 1, 0.3, 1]}}
                      onClick={() => {
                        const restore = undoJumpPage;
                        setUndoJumpPage(null);
                        if (undoJumpTimerRef.current) {
                          window.clearTimeout(undoJumpTimerRef.current);
                          undoJumpTimerRef.current = null;
                        }
                        jumpToStripPage(restore, false);
                      }}
                      className="liquid-rail-badge absolute top-full right-1 mt-2 inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-[10.5px] font-semibold text-white transition-transform active:scale-95 whitespace-nowrap"
                    >
                      <RotateCcw className="h-3 w-3 text-white/80" />
                      <span>Pg {undoJumpPage + 1}</span>
                    </motion.button>
                  ) : !sideScrubbing ? (
                    <motion.div
                      key="page-counter"
                      initial={{opacity: 0}}
                      animate={{opacity: 1}}
                      exit={{opacity: 0}}
                      transition={{duration: 0.14}}
                      className="liquid-rail-badge pointer-events-none absolute top-full mt-2 rounded-full px-2.5 py-1 font-mono text-[10.5px] font-semibold text-white/90 tabular-nums whitespace-nowrap"
                    >
                      <span ref={sideFooterPageRef}>
                        {currentPage + 1}/{pages.length}
                      </span>
                    </motion.div>
                  ) : null}
                </AnimatePresence>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      ) : (
        /* Paged Swipe Mode (RTL Manga / LTR Comic + Full Uncropped Original Page + Dual-Page Spreads) */
        <div className={`relative flex-1 min-h-0 h-full w-full overflow-hidden ${hudVisible ? 'mudai-reader-hud-mask' : ''}`}>
        <div
          ref={pagedStageRef}
          onClick={handleStageClick}
          onTouchStart={handleTouchStart}
          onTouchMove={handleTouchMove}
          onTouchEnd={handleTouchEnd}
          onPointerDown={handlePagedPointerDown}
          onPointerMove={handlePagedPointerMove}
          onPointerUp={handlePagedPointerUp}
          onPointerCancel={handlePagedPointerCancel}
          className={`relative h-full w-full ${canvasBgClass} overscroll-x-none ${
            zoom > 1.05
              ? 'flex items-center justify-center overflow-hidden touch-none cursor-grab active:cursor-grabbing'
              : isDualPairActive || zoomFit === 'fit_height'
                ? 'flex items-center justify-center overflow-hidden touch-none cursor-pointer sm:p-2'
                : 'flex flex-col items-center overflow-y-auto overflow-x-hidden touch-pan-y cursor-pointer no-scrollbar'
          }`}
        >
          {pages[currentPage] && (
            <div
              style={{
                transform: `translate3d(${pan.x + swipeOffsetX}px, ${pan.y}px, 0) scale(${zoom})`,
                willChange: zoom > 1.02 || swipeDragging ? 'transform' : undefined,
              }}
              className={`flex items-center justify-center ${
                isDualPairActive || zoomFit === 'fit_height'
                  ? 'h-full w-full max-h-full max-w-full'
                  : zoomFit === 'fit_width'
                    ? 'w-full min-h-full'
                    : 'w-full min-h-full sm:px-4'
              } ${
                !swipeDragging && zoom <= 1.02 ? 'transition-transform duration-180 ease-out' : ''
              } ${
                isDualPairActive
                  ? mode === 'rtl'
                    ? 'flex-row-reverse gap-1.5 px-1'
                    : 'flex-row gap-1.5 px-1'
                  : ''
              } ${proPrefs.ambientGlow ? 'drop-shadow-[0_0_48px_rgba(255,255,255,0.12)]' : ''}`}
            >
              {[currentPage, ...(isDualPairActive ? [currentPage + 1] : [])].map((pageIdx) => {
                const src = pages[pageIdx];
                if (!src) return null;
                const isFailed = Boolean(failedPages[pageIdx]);
                const retryKey = pageRetryNonce[pageIdx] || 0;
                if (isFailed) {
                  return (
                    <div
                      key={`${currentChapter?.id}_${pageIdx}_err`}
                      onClick={(e) => e.stopPropagation()}
                      className="flex min-h-[280px] min-w-[220px] flex-col items-center justify-center gap-3 rounded-2xl border border-white/10 bg-white/[0.04] p-6 text-center"
                    >
                      <p className="font-mono text-xs text-[#A1A1AA]">
                        Page {pageIdx + 1} failed to load
                      </p>
                      <button
                        type="button"
                        onClick={() => {
                          setFailedPages((prev) => ({...prev, [pageIdx]: false}));
                          setPageRetryNonce((prev) => ({
                            ...prev,
                            [pageIdx]: (prev[pageIdx] || 0) + 1,
                          }));
                        }}
                        className="liquid-glass-subtle inline-flex min-h-[40px] items-center gap-2 rounded-xl px-4 text-xs font-semibold text-white"
                      >
                        <RefreshCw className="h-3.5 w-3.5" />
                        <span>Retry Page</span>
                      </button>
                    </div>
                  );
                }
                return (
                  <img
                    key={`${currentChapter?.id}_${pageIdx}_r${retryKey}`}
                    src={
                      retryKey > 0
                        ? `${src}${src.includes('?') ? '&' : '?'}retry=${retryKey}`
                        : src
                    }
                    alt={`${series.title} Chapter ${currentChapter?.number} page ${pageIdx + 1}`}
                    referrerPolicy="no-referrer"
                    loading="eager"
                    decoding="async"
                    draggable={false}
                    style={{filter: pageFilterCss}}
                    onLoad={(e) => {
                      setFirstPageReady(true);
                      const img = e.currentTarget;
                      if (img.naturalWidth > 0 && img.naturalHeight > 0) {
                        const isWide = img.naturalWidth > img.naturalHeight * 1.12;
                        setWidePages((prev) =>
                          prev[pageIdx] === isWide ? prev : {...prev, [pageIdx]: isWide},
                        );
                      }
                    }}
                    onError={() =>
                      setFailedPages((prev) => ({...prev, [pageIdx]: true}))
                    }
                    className={`mudai-hd-image block select-none ${
                      isDualPairActive
                        ? 'max-h-full max-w-[calc(50%-3px)] w-auto h-auto object-contain'
                        : zoomFit === 'fit_height'
                          ? 'max-h-full max-w-full w-auto h-auto object-contain'
                          : zoomFit === 'fit_width'
                            ? 'w-full max-w-4xl h-auto my-auto'
                            : 'max-w-full sm:max-w-[min(100%,960px)] w-auto h-auto my-auto'
                    }`}
                  />
                );
              })}
            </div>
          )}

          {/* Live directional swipe pill feedback while dragging Left or Right */}
          {swipeDragging && Math.abs(swipeOffsetX) > 12 && (
            <div className="liquid-glass-lens pointer-events-none absolute bottom-24 left-1/2 -translate-x-1/2 z-30 rounded-full px-3.5 py-1.5 font-mono text-[11px] font-semibold text-white whitespace-nowrap">
              {(() => {
                const swipingLeft = swipeOffsetX < 0;
                const intendsNext = mode === 'rtl' ? !swipingLeft : swipingLeft;
                if (intendsNext) {
                  if (currentPage < pages.length - 1) return `Next Page (${currentPage + 2}/${pages.length})`;
                  return hasNextChapter ? 'Next Chapter' : 'Last Page';
                }
                if (currentPage > 0) return `Prev Page (${currentPage}/${pages.length})`;
                return hasPrevChapter ? 'Prev Chapter' : 'First Page';
              })()}
            </div>
          )}
        </div>
        </div>
      )}

      {/* Whisper-quiet corner readout when HUD is hidden (includes live ETA + Incognito mark) */}
      {!loading && !error && pages.length > 0 && !hudVisible && !sideScrubbing && comfort.alwaysShowPage && (
        <div className="pointer-events-none select-none absolute bottom-2.5 left-3.5 z-20 font-mono text-[10px] tracking-wide text-white/45 tabular-nums [text-shadow:0_1px_4px_rgba(0,0,0,0.95)]">
          ch. {currentChapter?.number} · {isDualPairActive ? `${currentPage + 1}-${currentPage + 2}` : currentPage + 1}/{pages.length}
          {remainingEtaLabel ? ` · ${remainingEtaLabel}` : ''}
          {incognito ? ' · incognito' : ''}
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
                  <p className="mt-1 text-[11px] text-[#A1A1AA]">Tap Left or Swipe Right</p>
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
                      Switch Left/Right direction, page fit, chapters, and settings.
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
                  <p className="mt-1 text-[11px] text-[#A1A1AA]">Tap Right or Swipe Left</p>
                </div>
              </div>
            )}
          </motion.div>
        )}
      </AnimatePresence>

      {/* Reworked In-Reader Chapters & Pinned Moments Sheet (Mobile-First 3D Liquid Glass) */}
      <AnimatePresence>
        {chapterListOpen && (
          <motion.div
            initial={{opacity: 0}}
            animate={{opacity: 1}}
            exit={{opacity: 0}}
            transition={{duration: 0.18}}
            className="fixed inset-0 z-40 flex items-end sm:items-center justify-center bg-black/75 backdrop-blur-md p-0 sm:p-4"
            onClick={() => setChapterListOpen(false)}
          >
            <motion.div
              initial={{opacity: 0, y: 32, scale: 0.98}}
              animate={{opacity: 1, y: 0, scale: 1}}
              exit={{opacity: 0, y: 24, scale: 0.98}}
              transition={SHEET_SPRING}
              onClick={(e) => e.stopPropagation()}
              className="liquid-glass-modal flex max-h-[86dvh] w-full max-w-lg flex-col rounded-t-3xl sm:rounded-3xl pb-safe overflow-hidden"
            >
              {/* Mobile drag handle */}
              <div className="flex justify-center pt-2.5 pb-1 sm:hidden">
                <div className="h-1.5 w-10 rounded-full bg-white/22" />
              </div>

              {/* Series Context Header */}
              <div className="flex items-center justify-between gap-3 px-4 sm:px-5 pt-2 sm:pt-4 pb-3 border-b border-white/10">
                <div className="min-w-0 flex-1">
                  <h3 className="truncate text-sm sm:text-base font-semibold text-[#F4F4F5]">
                    {getDisplayTitle(series, settings.preferEnglishTitles)}
                  </h3>
                  <p className="mt-0.5 font-mono text-[11px] text-[#A1A1AA] tabular-nums">
                    Reading Ch. {currentChapter?.number ?? '—'} ·{' '}
                    {currentChapterIndex >= 0 ? currentChapterIndex + 1 : 1} of{' '}
                    {orderedChapters.length}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setChapterListOpen(false)}
                  aria-label="Close chapter drawer"
                  className="liquid-glass-subtle flex h-11 w-11 sm:h-10 sm:w-10 shrink-0 items-center justify-center rounded-full text-[#A1A1AA] hover:text-white"
                >
                  <X className="h-4.5 w-4.5" />
                </button>
              </div>

              {/* Compact Quick Actions + Tab Switcher */}
              <div className="px-4 sm:px-5 pt-3 pb-2.5 space-y-2.5 border-b border-white/8">
                <div className="grid grid-cols-3 gap-2">
                  <button
                    type="button"
                    onClick={handleTogglePinCurrentPage}
                    className={`flex min-h-[40px] items-center justify-center gap-1.5 rounded-xl px-2.5 text-xs font-medium transition-colors ${
                      isCurrentPagePinned
                        ? 'liquid-chip-active'
                        : 'liquid-glass-subtle text-[#D4D4D8] hover:text-white'
                    }`}
                  >
                    <Bookmark className={`h-3.5 w-3.5 shrink-0 ${isCurrentPagePinned ? 'fill-current' : ''}`} />
                    <span className="truncate">{isCurrentPagePinned ? 'Pinned' : 'Pin Page'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => void toggleFavorite(series)}
                    className={`flex min-h-[40px] items-center justify-center gap-1.5 rounded-xl px-2.5 text-xs font-medium transition-colors ${
                      isFavorited
                        ? 'liquid-chip-active'
                        : 'liquid-glass-subtle text-[#D4D4D8] hover:text-white'
                    }`}
                  >
                    <Heart className={`h-3.5 w-3.5 shrink-0 ${isFavorited ? 'fill-current' : ''}`} />
                    <span className="truncate">{isFavorited ? 'Favorited' : 'Favorite'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setChapterListDesc((d) => !d)}
                    aria-label="Reverse chapter order"
                    className="liquid-glass-subtle flex min-h-[40px] items-center justify-center gap-1.5 rounded-xl px-2.5 text-xs font-medium text-[#D4D4D8] hover:text-white transition-colors"
                  >
                    <ArrowUpDown className="h-3.5 w-3.5 shrink-0" />
                    <span className="truncate">{chapterListDesc ? 'Newest' : 'Oldest'}</span>
                  </button>
                </div>

                <LiquidSegmentedControl<'chapters' | 'pins'>
                  variant="grid"
                  gridClassName="grid-cols-2"
                  layoutId="reader-chapter-drawer-tab"
                  ariaLabel="Chapter drawer section"
                  value={drawerTab}
                  onChange={setDrawerTab}
                  options={[
                    {value: 'chapters', label: 'Chapters', count: orderedChapters.length},
                    {
                      value: 'pins',
                      label: 'Pins',
                      count: momentPins.length,
                      icon: <Bookmark className="h-3.5 w-3.5" />,
                    },
                  ]}
                />

                {drawerTab === 'chapters' && orderedChapters.length > 6 && (
                  <div className="relative">
                    <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#71717A]" />
                    <input
                      type="text"
                      value={chapterSearch}
                      onChange={(e) => setChapterSearch(e.target.value)}
                      placeholder="Jump to chapter number or title..."
                      className="liquid-glass-subtle min-h-[42px] w-full rounded-xl pl-10 pr-9 text-xs sm:text-sm text-[#F4F4F5] placeholder-[#71717A] focus:border-white/30 focus:outline-none"
                    />
                    {chapterSearch && (
                      <button
                        type="button"
                        onClick={() => setChapterSearch('')}
                        aria-label="Clear chapter search"
                        className="absolute right-2 top-1/2 -translate-y-1/2 flex h-7 w-7 items-center justify-center rounded-lg text-[#A1A1AA] hover:text-white"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                )}
              </div>

              {drawerTab === 'pins' ? (
                <div className="flex-1 overflow-y-auto overscroll-contain px-4 py-3 space-y-2">
                  {momentPins.length === 0 ? (
                    <div className="py-10 text-center space-y-3">
                      <div className="liquid-glass-subtle mx-auto flex h-12 w-12 items-center justify-center rounded-2xl text-[#A1A1AA]">
                        <Bookmark className="h-5 w-5" />
                      </div>
                      <div className="space-y-1">
                        <p className="text-sm font-semibold text-[#F4F4F5]">No pinned moments yet</p>
                        <p className="text-xs text-[#A1A1AA] max-w-xs mx-auto leading-relaxed">
                          Pin any panel to jump straight back to your favorite moments later.
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={handleTogglePinCurrentPage}
                        className="liquid-glass-accent inline-flex min-h-[42px] items-center gap-2 rounded-xl px-4 text-xs font-semibold text-white"
                      >
                        <Bookmark className="h-3.5 w-3.5" />
                        <span>
                          Pin Ch. {currentChapter?.number} · Pg {currentPage + 1}
                        </span>
                      </button>
                    </div>
                  ) : (
                    momentPins.map((pin) => (
                      <div
                        key={pin.id}
                        className="flex items-center justify-between gap-2 rounded-2xl border border-white/10 bg-white/[0.04] px-3.5 py-2.5"
                      >
                        <button
                          type="button"
                          onClick={() => handleJumpToPin(pin)}
                          className="min-w-0 flex-1 text-left"
                        >
                          <p className="font-mono text-xs font-semibold text-[#F4F4F5] tabular-nums">
                            Ch. {pin.chapterNumber} · Page {pin.pageIndex + 1}
                          </p>
                          <p className="truncate text-[11px] text-[#A1A1AA]">
                            {pin.note || 'Pinned panel moment'}
                          </p>
                        </button>
                        <button
                          type="button"
                          onClick={() => setMomentPins(removePageMoment(series.id, pin.id))}
                          aria-label="Remove pin"
                          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-[#71717A] hover:bg-white/[0.06] hover:text-white"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    ))
                  )}
                </div>
              ) : (
                <div className="flex-1 overflow-y-auto overscroll-contain px-3 sm:px-4 py-2.5 space-y-1.5">
                  {displayedDrawerChapters.length === 0 ? (
                    <div className="py-10 text-center space-y-2">
                      <BookOpen className="mx-auto h-7 w-7 text-[#64748B]" strokeWidth={1.5} />
                      <p className="text-sm font-medium text-[#E4E4E7]">No matching chapters</p>
                      <p className="text-xs text-[#71717A]">
                        Try another chapter number or clear the filter.
                      </p>
                    </div>
                  ) : (
                    displayedDrawerChapters.map((ch) => {
                      const isCurrent = ch.id === currentChapter?.id;
                      const isRead = libEntry?.readChapterIds.includes(ch.id) ?? false;
                      const isSavedOffline = Boolean(offlineChapters[ch.id]);
                      const realIndex = orderedChapters.findIndex((c) => c.id === ch.id);

                      return (
                        <button
                          key={ch.id}
                          ref={isCurrent ? activeChapterRowRef : undefined}
                          type="button"
                          onClick={() => {
                            if (realIndex >= 0 && !isCurrent) {
                              switchChapter(realIndex);
                            }
                            setChapterListOpen(false);
                          }}
                          className={`flex min-h-[54px] w-full items-center justify-between gap-3 rounded-2xl border px-3.5 py-2.5 text-left transition-all ${
                            isCurrent
                              ? 'liquid-chip-active text-white'
                              : 'border-transparent bg-white/[0.025] hover:border-white/12 hover:bg-[#111320]/80'
                          }`}
                        >
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 min-w-0">
                              <span
                                className={`font-mono text-sm font-semibold tabular-nums shrink-0 ${
                                  isCurrent
                                    ? 'text-white'
                                    : isRead
                                      ? 'text-[#71717A]'
                                      : 'text-[#F4F4F5]'
                                }`}
                              >
                                Ch. {ch.number}
                              </span>
                              {ch.title &&
                                !new RegExp(`^(?:chapter|ch\\.?)\\s*${ch.number.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i').test(
                                  ch.title.trim(),
                                ) && (
                                  <span
                                    className={`text-xs sm:text-sm leading-snug ${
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
                            {(ch.scanlator || isSavedOffline) && (
                              <p className="mt-0.5 flex flex-wrap items-center gap-x-1.5 text-[11px] text-[#71717A]">
                                {ch.scanlator ? <span>{ch.scanlator}</span> : null}
                                {ch.scanlator && isSavedOffline ? <span>·</span> : null}
                                {isSavedOffline ? <span className="text-[#A1A1AA]">Offline</span> : null}
                              </p>
                            )}
                          </div>

                          <div className="shrink-0 flex items-center gap-1.5">
                            {isCurrent ? (
                              <span className="rounded-lg border border-white/20 bg-white/10 px-2 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-wider text-white">
                                Reading
                              </span>
                            ) : isRead ? (
                              <Check className="h-4 w-4 text-[#71717A]" />
                            ) : null}
                          </div>
                        </button>
                      );
                    })
                  )}
                </div>
              )}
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
                <LiquidSegmentedControl
                  variant="grid"
                  gridClassName="grid-cols-2"
                  layoutId="reader-sheet-mode-lens"
                  ariaLabel="Reading direction"
                  value={mode}
                  onChange={(val) => handleSwitchMode(val, true, true)}
                  options={[
                    {value: 'long_strip', label: 'Long Strip'},
                    {value: 'long_strip_gap', label: 'Strip + Gap'},
                    {value: 'rtl', label: 'Manga RTL'},
                    {value: 'ltr', label: 'Comic LTR'},
                  ]}
                />
              </div>

              {!isStripMode && (
                <div className="space-y-3">
                  <div>
                    <p className="text-xs font-medium text-[#94A3B8] mb-2">Page Scaling</p>
                    <LiquidSegmentedControl
                      variant="grid"
                      gridClassName="grid-cols-3"
                      layoutId="reader-sheet-zoom-lens"
                      ariaLabel="Page scaling"
                      value={zoomFit}
                      onChange={(val) => {
                        setZoomFit(val);
                        resetZoom();
                        void updateSettings({defaultZoomFit: val});
                      }}
                      options={[
                        {value: 'fit_height', label: 'Full Page'},
                        {value: 'fit_width', label: 'Fit Width'},
                        {value: 'original', label: 'Original'},
                      ]}
                    />
                  </div>
                  <div className="flex items-center justify-between gap-4">
                    <div className="flex items-start gap-2.5">
                      <BookOpen className="mt-0.5 h-4 w-4 shrink-0 text-[#D4D4D8]" />
                      <div>
                        <p className="text-sm font-medium text-[#F5F7FA]">Dual-Page Spreads</p>
                        <p className="text-xs text-[#94A3B8]">
                          Display two pages side-by-side; wide spreads automatically show solo.
                        </p>
                      </div>
                    </div>
                    <LiquidSwitch
                      checked={proPrefs.dualPageMode}
                      onChange={(next) => updateProPrefs({dualPageMode: next})}
                      ariaLabel="Dual-Page Spreads"
                    />
                  </div>
                </div>
              )}

              {/* Page-Only Color Filters & Canvas Background (never affects HUD!) */}
              <div className="border-t border-white/10 pt-4 space-y-3">
                <div>
                  <p className="text-xs font-medium text-[#A1A1AA] mb-2">Page Color Filter</p>
                  <div className="grid grid-cols-5 gap-1.5">
                    {(
                      [
                        ['none', 'Normal'],
                        ['grayscale', 'B&W'],
                        ['warm_sepia', 'Warm'],
                        ['invert', 'Invert'],
                        ['oled_night', 'Night'],
                      ] as Array<[ReaderColorFilter, string]>
                    ).map(([val, label]) => (
                      <button
                        key={val}
                        type="button"
                        onClick={() => updateProPrefs({colorFilter: val})}
                        className={`min-h-[36px] rounded-xl text-[11px] font-medium transition-colors ${
                          proPrefs.colorFilter === val
                            ? 'liquid-chip-active'
                            : 'liquid-glass-subtle text-[#A1A1AA] hover:text-white'
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <p className="text-xs font-medium text-[#A1A1AA] mb-2">Canvas Background</p>
                  <div className="grid grid-cols-3 gap-1.5">
                    {(
                      [
                        ['oled_black', 'OLED Black'],
                        ['dark_slate', 'Dark Slate'],
                        ['warm_paper', 'Warm Charcoal'],
                      ] as Array<[ReaderCanvasBg, string]>
                    ).map(([val, label]) => (
                      <button
                        key={val}
                        type="button"
                        onClick={() => updateProPrefs({canvasBg: val})}
                        className={`min-h-[36px] rounded-xl text-[11px] font-medium transition-colors ${
                          proPrefs.canvasBg === val
                            ? 'liquid-chip-active'
                            : 'liquid-glass-subtle text-[#A1A1AA] hover:text-white'
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Night Brightness Dimmer & Contrast */}
                <div className="space-y-2.5 pt-1">
                  <div className="flex items-center justify-between">
                    <span className="inline-flex items-center gap-2 text-xs font-medium text-[#F4F4F5]">
                      <Moon className="h-3.5 w-3.5 text-[#D4D4D8]" />
                      <span>Page Brightness</span>
                    </span>
                    <span className="font-mono text-xs text-[#94A3B8] tabular-nums">
                      {comfort.brightness}%
                    </span>
                  </div>
                  <LiquidSlider
                    min={40}
                    max={100}
                    step={5}
                    value={comfort.brightness}
                    onChange={(v) => updateComfort({brightness: v})}
                    ariaLabel="Page brightness"
                    formatValueText={(v) => `${v}%`}
                  />
                </div>

                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-medium text-[#F4F4F5]">Page Contrast</span>
                    <span className="font-mono text-xs text-[#94A3B8] tabular-nums">
                      {proPrefs.contrast}%
                    </span>
                  </div>
                  <LiquidSlider
                    min={75}
                    max={135}
                    step={5}
                    value={proPrefs.contrast}
                    onChange={(v) => updateProPrefs({contrast: v})}
                    ariaLabel="Page contrast"
                    formatValueText={(v) => `${v}%`}
                  />
                </div>

                {isStripMode && (
                  <div className="grid grid-cols-2 gap-3.5 pt-1">
                    <div className="space-y-1">
                      <div className="flex items-center justify-between">
                        <span className="text-xs text-[#A1A1AA]">Panel Gap</span>
                        <span className="font-mono text-[11px] text-[#E4E4E7] tabular-nums">
                          {effectiveStripGapPx}px
                        </span>
                      </div>
                      <LiquidSlider
                        min={0}
                        max={48}
                        step={4}
                        value={proPrefs.pageGapPx}
                        onChange={(v) => updateProPrefs({pageGapPx: v})}
                        ariaLabel="Strip panel gap"
                        formatValueText={(v) => `${v}px`}
                      />
                    </div>
                    <div className="space-y-1">
                      <div className="flex items-center justify-between">
                        <span className="text-xs text-[#A1A1AA]">Side Padding</span>
                        <span className="font-mono text-[11px] text-[#E4E4E7] tabular-nums">
                          {proPrefs.sidePaddingPx}px
                        </span>
                      </div>
                      <LiquidSlider
                        min={0}
                        max={80}
                        step={8}
                        value={proPrefs.sidePaddingPx}
                        onChange={(v) => updateProPrefs({sidePaddingPx: v})}
                        ariaLabel="Strip side padding"
                        formatValueText={(v) => `${v}px`}
                      />
                    </div>
                  </div>
                )}
              </div>

              {/* Simple Reading Comfort & Pro Toggles */}
              <div className="space-y-3.5 border-t border-white/10 pt-4">
                <div className="flex items-center justify-between gap-4">
                  <div className="flex items-start gap-2.5">
                    <EyeOff className="mt-0.5 h-4 w-4 shrink-0 text-[#D4D4D8]" />
                    <div>
                      <p className="text-sm font-medium text-[#F5F7FA]">Incognito Mode</p>
                      <p className="text-xs text-[#94A3B8]">
                        Pause saving reading progress, history, and stats while reading.
                      </p>
                    </div>
                  </div>
                  <LiquidSwitch
                    checked={incognito}
                    onChange={toggleIncognito}
                    ariaLabel="Incognito Mode"
                  />
                </div>

                <div className="flex items-center justify-between gap-4">
                  <div className="flex items-start gap-2.5">
                    <Clock className="mt-0.5 h-4 w-4 shrink-0 text-[#D4D4D8]" />
                    <div>
                      <p className="text-sm font-medium text-[#F5F7FA]">Live Chapter ETA</p>
                      <p className="text-xs text-[#94A3B8]">
                        Show live estimated minutes remaining based on your pace.
                      </p>
                    </div>
                  </div>
                  <LiquidSwitch
                    checked={proPrefs.showReadingEta}
                    onChange={(next) => updateProPrefs({showReadingEta: next})}
                    ariaLabel="Live Chapter ETA"
                  />
                </div>

                <div className="flex items-center justify-between gap-4">
                  <div className="flex items-start gap-2.5">
                    <Sparkles className="mt-0.5 h-4 w-4 shrink-0 text-[#D4D4D8]" />
                    <div>
                      <p className="text-sm font-medium text-[#F5F7FA]">Ambient Panel Glow</p>
                      <p className="text-xs text-[#94A3B8]">
                        Subtle soft edge light behind panels in dark rooms.
                      </p>
                    </div>
                  </div>
                  <LiquidSwitch
                    checked={proPrefs.ambientGlow}
                    onChange={(next) => updateProPrefs({ambientGlow: next})}
                    ariaLabel="Ambient Panel Glow"
                  />
                </div>

                <div className="flex items-center justify-between gap-4">
                  <div>
                    <p className="text-sm font-medium text-[#F5F7FA]">Always Show Page Number</p>
                    <p className="text-xs text-[#94A3B8]">
                      Keep a subtle page counter visible even when controls hide.
                    </p>
                  </div>
                  <LiquidSwitch
                    checked={comfort.alwaysShowPage}
                    onChange={(next) => updateComfort({alwaysShowPage: next})}
                    ariaLabel="Always Show Page Number"
                  />
                </div>

                {isStripMode && (
                  <div className="flex items-center justify-between gap-4">
                    <div>
                      <p className="text-sm font-medium text-[#F5F7FA]">Tap Edges to Scroll</p>
                      <p className="text-xs text-[#94A3B8]">
                        Tap bottom of screen to glide down, top to glide up, center for HUD.
                      </p>
                    </div>
                    <LiquidSwitch
                      checked={comfort.tapEdgeScroll}
                      onChange={(next) => updateComfort({tapEdgeScroll: next})}
                      ariaLabel="Tap Edges to Scroll"
                    />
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
                    <LiquidSwitch
                      checked={settings.dataSaver}
                      onChange={(next) => void updateSettings({dataSaver: next})}
                      ariaLabel="Data Saver Mode"
                    />
                  </div>
                )}

                {series.sourceId !== 'local' && (
                  <div className="space-y-2.5">
                    <div className="flex items-center justify-between gap-4">
                      <div className="flex items-start gap-2.5">
                        <Download className="mt-0.5 h-4 w-4 shrink-0 text-[#D4D4D8]" />
                        <div>
                          <p className="text-sm font-medium text-[#F5F7FA]">Download While Reading</p>
                          <p className="text-xs text-[#94A3B8]">
                            Auto-save current &amp; upcoming chapters offline in the background.
                          </p>
                        </div>
                      </div>
                      <LiquidSwitch
                        checked={Boolean(settings.autoDownloadWhileReading)}
                        onChange={(next) => {
                          void updateSettings({autoDownloadWhileReading: next});
                          notify(
                            next
                              ? `Download While Reading ON (+${settings.autoDownloadAheadCount ?? 3} chapters ahead)`
                              : 'Download While Reading OFF',
                          );
                        }}
                        ariaLabel="Download While Reading"
                      />
                    </div>
                    {settings.autoDownloadWhileReading && (
                      <div className="flex items-center justify-between gap-2 pl-6">
                        <span className="text-xs text-[#94A3B8]">Download ahead</span>
                        <div className="flex items-center gap-1.5">
                          {[1, 3, 5, 10].map((count) => {
                            const active = (settings.autoDownloadAheadCount ?? 3) === count;
                            return (
                              <button
                                key={count}
                                type="button"
                                onClick={() => void updateSettings({autoDownloadAheadCount: count})}
                                className={`min-h-[30px] rounded-xl px-2.5 font-mono text-xs font-semibold transition-colors ${
                                  active
                                    ? 'bg-white text-black'
                                    : 'bg-white/[0.06] text-[#D4D4D8] hover:bg-white/[0.12] hover:text-white'
                                }`}
                              >
                                +{count}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    )}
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
                  <LiquidSwitch
                    checked={soundEnabled}
                    onChange={setSoundEnabled}
                    ariaLabel="Click Sound Effects"
                  />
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
                  <LiquidSwitch
                    checked={hapticsEnabled}
                    onChange={setHapticsEnabled}
                    ariaLabel="Haptic Vibration"
                  />
                </div>
              </div>

              <button
                type="button"
                onClick={() => setSettingsOpen(false)}
                className="liquid-glass-accent min-h-[44px] w-full rounded-2xl text-sm font-semibold text-white"
              >
                Done
              </button>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Bottom Auto-Hiding Full-Width Edge-to-Edge Apple Liquid Glass Controls Dock */}
      <footer
        className={`mudai-dock-bottom absolute -bottom-[2px] -left-[2px] -right-[2px] z-30 rounded-none pb-safe-bleed transition-[transform,opacity] duration-200 ease-out ${
          hudVisible
            ? 'translate-y-0 opacity-100 pointer-events-auto'
            : 'translate-y-[calc(100%+4px)] opacity-0 pointer-events-none'
        }`}
      >
        <div className="mx-auto w-full max-w-6xl px-3 sm:px-5 py-2.5 space-y-2">
          {/* Precision centered glass page scrubber shown in paged RTL/LTR modes */}
          {!isStripMode && (
            <div className="flex items-center gap-3 px-1">
              <span className="min-w-[2.75rem] font-mono text-xs font-semibold text-[#F4F4F5] tabular-nums whitespace-nowrap">
                {pages.length ? `${currentPage + 1}/${pages.length}` : '0/0'}
              </span>

              <LiquidSlider
                min={0}
                max={Math.max(0, pages.length - 1)}
                step={1}
                value={Math.min(currentPage, Math.max(0, pages.length - 1))}
                onChange={handleScrub}
                ariaLabel="Page progress scrubber"
                formatValueText={(v) => `Page ${v + 1} of ${pages.length}`}
                variant="scrubber"
                className="flex-1"
                renderTooltip={(val, pct) => (
                  <>
                    Page {val + 1} of {pages.length}
                    <span className="ml-1.5 text-[#A1A1AA]">{pct}%</span>
                  </>
                )}
              />

              <span className="min-w-[2.5rem] text-right font-mono text-[11px] text-[#A1A1AA] tabular-nums whitespace-nowrap">
                {pagePct}%
              </span>
            </div>
          )}

          {/* Controls row */}
          <div className="flex flex-wrap items-center justify-between gap-1.5 sm:gap-2">
            <div className="flex items-center gap-1">
              <button
                type="button"
                disabled={!hasPrevChapter}
                onClick={() => switchChapter(currentChapterIndex - 1)}
                className="liquid-hud-btn inline-flex min-h-[38px] items-center justify-center rounded-full px-3 text-xs font-medium text-[#F4F4F5] disabled:opacity-35 whitespace-nowrap"
              >
                Prev Ch
              </button>
              <button
                type="button"
                disabled={!hasNextChapter}
                onClick={() => switchChapter(currentChapterIndex + 1)}
                className="liquid-hud-btn inline-flex min-h-[38px] items-center justify-center rounded-full px-3 text-xs font-medium text-[#F4F4F5] disabled:opacity-35 whitespace-nowrap"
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
              {/* Instant Left-to-Right / Right-to-Left Direction Option in Paged Mode — opens Tap-Zone Guide */}
              {!isStripMode && (
                <div
                  role="group"
                  aria-label="Reading direction"
                  className="inline-flex items-center rounded-full border border-white/12 bg-white/[0.04] p-0.5"
                >
                  <button
                    type="button"
                    onClick={() => {
                      if (mode !== 'rtl') {
                        handleSwitchMode('rtl', true, false);
                      }
                    }}
                    className={`inline-flex min-h-[32px] items-center justify-center rounded-full px-2.5 text-[11px] font-semibold transition-colors whitespace-nowrap ${
                      mode === 'rtl'
                        ? 'liquid-chip-active'
                        : 'text-[#A1A1AA] hover:text-white'
                    }`}
                  >
                    ← RTL
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      if (mode !== 'ltr') {
                        handleSwitchMode('ltr', true, false);
                      }
                    }}
                    className={`inline-flex min-h-[32px] items-center justify-center rounded-full px-2.5 text-[11px] font-semibold transition-colors whitespace-nowrap ${
                      mode === 'ltr'
                        ? 'liquid-chip-active'
                        : 'text-[#A1A1AA] hover:text-white'
                    }`}
                  >
                    LTR →
                  </button>
                </div>
              )}

              {/* Quick Page Fit Cycle (Full Page / Fit Width / Original) on ALL screen sizes */}
              {!isStripMode && (
                <button
                  type="button"
                  onClick={() => {
                    const order: ZoomFit[] = ['fit_height', 'fit_width', 'original'];
                    const next = order[(order.indexOf(zoomFit) + 1) % order.length];
                    setZoomFit(next);
                    resetZoom();
                    resetPagedScrollPosition();
                    void updateSettings({defaultZoomFit: next});
                  }}
                  aria-label="Cycle page fit mode"
                  title="Switch between Full Page, Fit Width, and Original"
                  className="liquid-hud-btn inline-flex min-h-[36px] items-center gap-1 rounded-full px-2.5 text-[11px] font-semibold text-[#E4E4E7] hover:text-white whitespace-nowrap"
                >
                  {zoomFit === 'fit_height' ? (
                    <Minimize2 className="h-3.5 w-3.5" />
                  ) : (
                    <Maximize2 className="h-3.5 w-3.5" />
                  )}
                  <span>
                    {zoomFit === 'fit_height' ? 'Full' : zoomFit === 'fit_width' ? 'Width' : 'Orig'}
                  </span>
                </button>
              )}

              {isStripMode && (
                autoScrollSpeed === 0 ? (
                  <button
                    type="button"
                    onClick={() => setAutoScrollSpeed(1)}
                    aria-label="Start smooth auto scroll"
                    className="liquid-hud-btn inline-flex min-h-[38px] items-center gap-1.5 rounded-full px-3 text-xs font-semibold whitespace-nowrap text-[#CBD5E1] hover:text-white"
                  >
                    <Play className="h-3.5 w-3.5" />
                    <span>Auto</span>
                  </button>
                ) : (
                  <div className="inline-flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() =>
                        setAutoScrollSpeed((prev) =>
                          prev >= 6 ? 1 : ((prev + 1) as AutoScrollSpeed),
                        )
                      }
                      aria-label={`Auto scroll speed ${autoScrollSpeed}x, tap to increase up to 6x`}
                      title="Tap to step speed (1x to 6x)"
                      className="liquid-hud-btn liquid-hud-btn-active inline-flex min-h-[38px] items-center gap-1 rounded-full px-3 text-xs font-semibold tabular-nums whitespace-nowrap"
                    >
                      <span>{autoScrollSpeed}x</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setAutoScrollSpeed(0)}
                      aria-label="Stop auto scroll"
                      title="Stop auto scroll"
                      className="liquid-hud-btn inline-flex min-h-[38px] min-w-[38px] items-center justify-center rounded-full text-[#E4E4E7] hover:text-white"
                    >
                      <Pause className="h-3.5 w-3.5" />
                    </button>
                  </div>
                )
              )}

              <button
                type="button"
                onClick={() => adjustZoom(-0.25)}
                disabled={zoom <= 1}
                aria-label="Zoom out"
                className="liquid-hud-btn hidden sm:flex min-h-[38px] min-w-[38px] items-center justify-center rounded-full text-[#F5F7FA] disabled:opacity-35"
              >
                <ZoomOut className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={resetZoom}
                disabled={zoom === 1}
                aria-label="Reset zoom"
                className="liquid-hud-btn hidden sm:flex min-h-[38px] min-w-[38px] items-center justify-center rounded-full text-[#94A3B8] hover:text-white disabled:opacity-35"
              >
                <RotateCcw className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => adjustZoom(0.25)}
                disabled={zoom >= 3}
                aria-label="Zoom in"
                className="liquid-hud-btn hidden sm:flex min-h-[38px] min-w-[38px] items-center justify-center rounded-full text-[#F5F7FA] disabled:opacity-35"
              >
                <ZoomIn className="h-4 w-4" />
              </button>
            </div>
          </div>
        </div>
      </footer>

      <NativeActionSheet
        open={titleMenuOpen}
        title={getDisplayTitle(series, settings.preferEnglishTitles)}
        subtitle={currentChapter ? `Chapter ${currentChapter.number} · Page ${currentPage + 1}/${pages.length || 1}` : undefined}
        onClose={() => setTitleMenuOpen(false)}
        actions={[
          {
            id: 'copy-reader-title',
            label: 'Copy Title',
            sublabel: getDisplayTitle(series, settings.preferEnglishTitles),
            icon: <Copy className="h-4 w-4" />,
            onSelect: () => {
              const titleText = getDisplayTitle(series, settings.preferEnglishTitles);
              void copyTextToClipboard(titleText).then((ok) =>
                notify(ok ? 'Title copied.' : 'Could not copy title.', ok ? 'success' : 'error'),
              );
            },
          },
          {
            id: 'copy-reader-chapter',
            label: 'Copy Chapter Info',
            sublabel: `${getDisplayTitle(series, settings.preferEnglishTitles)} — Ch. ${currentChapter?.number ?? ''}`,
            icon: <BookOpen className="h-4 w-4" />,
            onSelect: () => {
              const refText = `${getDisplayTitle(series, settings.preferEnglishTitles)} — Ch. ${currentChapter?.number ?? ''} (Pg ${currentPage + 1})`;
              void copyTextToClipboard(refText).then((ok) =>
                notify(ok ? 'Chapter info copied.' : 'Could not copy.', ok ? 'success' : 'error'),
              );
            },
          },
          {
            id: 'pin-reader-page',
            label: isCurrentPagePinned ? 'Remove Page Pin' : 'Pin Current Page',
            sublabel: `Ch. ${currentChapter?.number ?? ''} · Page ${currentPage + 1}`,
            icon: <Bookmark className={`h-4 w-4 ${isCurrentPagePinned ? 'fill-current' : ''}`} />,
            onSelect: handleTogglePinCurrentPage,
          },
          {
            id: 'open-chapters',
            label: 'Open Chapters List',
            sublabel: `${orderedChapters.length} chapters available`,
            icon: <ChevronDown className="h-4 w-4" />,
            onSelect: () => {
              setDrawerTab('chapters');
              setChapterListOpen(true);
            },
          },
        ]}
      />
    </div>
  );
};
