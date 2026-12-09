import React, {useEffect, useMemo, useRef, useState} from 'react';
import {createPortal} from 'react-dom';
import {AnimatePresence, motion} from 'motion/react';
import {
  ArrowDownToLine,
  ArrowDownUp,
  Bell,
  BellOff,
  Bookmark,
  BookmarkCheck,
  CalendarClock,
  Check,
  CheckCheck,
  Copy,
  Download,
  Eye,
  EyeOff,
  FileText,
  Filter,
  Heart,
  Image as ImageIcon,
  Languages,
  Play,
  Repeat,
  Search,
  Share2,
  Star,
  Trash2,
  X,
} from 'lucide-react';
import {useApp} from '../context/AppContext';
import {createMacAppMotion, MAC_BACKDROP_TRANSITION} from '../services/macMotion';
import {
  formatReleasePredictionLabel,
  getBookmarkedChapters,
  getPageMoments,
  getSeriesNote,
  predictNextRelease,
  removePageMoment,
  setSeriesNote,
  toggleBookmarkedChapter,
  type PageMomentPin,
} from '../services/readerEnhancements';
import {
  dedupeChaptersForReader,
  getDisplayTitle,
  getSecondaryTitle,
  resolveAdapter,
} from '../services/sourceRegistry';
import type {Chapter, Series, ShelfType} from '../types/reader';
import {CoverImage} from './CoverImage';
import {
  copyTextToClipboard,
  NativeActionSheet,
  shareSeriesText,
  useLongPress,
  type NativeSheetAction,
} from './NativeCopySheet';

interface SeriesDetailModalProps {
  series: Series;
  onClose: () => void;
  onOpenReader: (series: Series, chapters: Chapter[], chapterId: string, initialPage?: number) => void;
  onMigratedSeries?: (nextSeries: Series) => void;
}

const SHELVES: Array<{value: ShelfType; label: string}> = [
  {value: 'reading', label: 'Reading'},
  {value: 'plan_to_read', label: 'Plan to Read'},
  {value: 'completed', label: 'Completed'},
  {value: 'on_hold', label: 'On Hold'},
];

const EASE_FLOW = [0.16, 1, 0.3, 1] as const;

export const SeriesDetailModal: React.FC<SeriesDetailModalProps> = ({
  series,
  onClose,
  onOpenReader,
  onMigratedSeries,
}) => {
  const {
    library,
    extensions,
    settings,
    updateSettings,
    toggleBlockScanlator,
    togglePreferScanlator,
    offlineChapters,
    downloadProgress,
    addOrUpdateLibrary,
    removeFromLibrary,
    bulkMarkChaptersRead,
    migrateLibrarySeries,
    toggleFavorite,
    toggleSeriesAlerts,
    setSeriesShelf,
    setSeriesRating,
    downloadChapter,
    removeDownloadedChapter,
    notify,
  } = useApp();

  const [chapters, setChapters] = useState<Chapter[]>([]);
  const [loadingChapters, setLoadingChapters] = useState(true);
  const [chapterError, setChapterError] = useState<string | null>(null);
  const [sortDesc, setSortDesc] = useState(true);
  const [chapterQuery, setChapterQuery] = useState('');
  const [chapterFilter, setChapterFilter] = useState<'all' | 'unread' | 'bookmarked' | 'offline'>('all');
  const [downloadingAll, setDownloadingAll] = useState(false);
  const [showBatchMenu, setShowBatchMenu] = useState(false);
  const [customStartChapter, setCustomStartChapter] = useState('');
  const [batchProgress, setBatchProgress] = useState<{
    done: number;
    total: number;
    currentNum: string;
  } | null>(null);
  const cancelBatchRef = useRef(false);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      cancelBatchRef.current = true;
    };
  }, []);

  // Personal notes, chapter bookmarks, and pinned page moments
  const [seriesNote, setSeriesNoteState] = useState(() => getSeriesNote(series.id));
  const [notesOpen, setNotesOpen] = useState(false);
  const [bookmarkedChapterIds, setBookmarkedChapterIds] = useState<string[]>(() =>
    getBookmarkedChapters(series.id),
  );
  const [pageMoments, setPageMoments] = useState<PageMomentPin[]>(() => getPageMoments(series.id));

  // Source Migration state
  const [migrateOpen, setMigrateOpen] = useState(false);
  const [migratingSearch, setMigratingSearch] = useState(false);
  const [migrationCandidates, setMigrationCandidates] = useState<
    Array<{series: Series; sourceName: string; chapters: Chapter[]}>
  >([]);
  const [migratingId, setMigratingId] = useState<string | null>(null);

  // Scanlator filtering controls
  const [selectedScanlator, setSelectedScanlator] = useState<string | null>(null);
  const [showBlockedHere, setShowBlockedHere] = useState(false);
  const [showScanlatorManager, setShowScanlatorManager] = useState(false);
  const [copyMenuOpen, setCopyMenuOpen] = useState(false);
  const [hdCoverOpen, setHdCoverOpen] = useState(false);

  const titleLongPress = useLongPress(() => setCopyMenuOpen(true));

  useEffect(() => {
    setSeriesNoteState(getSeriesNote(series.id));
    setBookmarkedChapterIds(getBookmarkedChapters(series.id));
    setPageMoments(getPageMoments(series.id));
    setNotesOpen(false);
    setMigrateOpen(false);
    setCopyMenuOpen(false);
    setHdCoverOpen(false);
    setMigrationCandidates([]);
  }, [series.id]);

  const firstChapterRowRef = useRef<HTMLDivElement | null>(null);
  const macMotion = useMemo(() => createMacAppMotion(0.76), [series.id]);

  const libEntry = library[series.id];
  const inLibrary = Boolean(libEntry);
  const sourceName =
    extensions.find((e) => e.id === series.sourceId)?.name || series.sourceId;

  const displayTitle = getDisplayTitle(series, settings.preferEnglishTitles);
  const secondaryTitle = getSecondaryTitle(series, settings.preferEnglishTitles);

  const blockedSet = useMemo(
    () => new Set((settings.blockedScanlators || []).map((s) => s.toLowerCase())),
    [settings.blockedScanlators],
  );
  const preferredSet = useMemo(
    () => new Set((settings.preferredScanlators || []).map((s) => s.toLowerCase())),
    [settings.preferredScanlators],
  );

  useEffect(() => {
    let active = true;
    const load = async () => {
      setLoadingChapters(true);
      setChapterError(null);
      setSelectedScanlator(null);
      try {
        const adapter = resolveAdapter(series.sourceId, extensions);
        const list = await adapter.getChapters(series.id);
        if (active) {
          setChapters(list);
          setLoadingChapters(false);
        }
      } catch (err) {
        if (active) {
          const localDownloaded = Object.values(offlineChapters)
            .filter((meta) => meta.seriesId === series.id)
            .map<Chapter>((meta) => ({
              id: meta.chapterId,
              seriesId: meta.seriesId,
              sourceId: meta.sourceId,
              number: meta.chapterNumber,
              title: meta.chapterTitle,
              publishedAt: new Date(meta.downloadedAt).toISOString(),
              pageCount: meta.pageCount,
              language: 'en',
              scanlator: 'Offline Copy',
            }));
          if (localDownloaded.length > 0) {
            setChapters(localDownloaded);
            setChapterError(null);
          } else {
            setChapterError(err instanceof Error ? err.message : 'Unable to fetch chapter list.');
          }
          setLoadingChapters(false);
        }
      }
    };
    void load();
    return () => {
      active = false;
    };
  }, [series.id, series.sourceId, extensions, offlineChapters]);

  // Unique scanlators present in this series' chapters
  const scanlatorGroups = useMemo(() => {
    const counts = new Map<string, number>();
    for (const ch of chapters) {
      const name = ch.scanlator?.trim() || 'No Group';
      counts.set(name, (counts.get(name) ?? 0) + 1);
    }
    return Array.from(counts.entries())
      .map(([name, count]) => ({
        name,
        count,
        isBlocked: blockedSet.has(name.toLowerCase()),
        isPreferred: preferredSet.has(name.toLowerCase()),
      }))
      .sort((a, b) => {
        if (a.isPreferred !== b.isPreferred) return a.isPreferred ? -1 : 1;
        if (a.isBlocked !== b.isBlocked) return a.isBlocked ? 1 : -1;
        return b.count - a.count;
      });
  }, [chapters, blockedSet, preferredSet]);

  const visibleChaptersByScanlator = useMemo(() => {
    return chapters.filter((ch) => {
      const sc = (ch.scanlator?.trim() || 'No Group').toLowerCase();
      if (selectedScanlator) {
        return sc === selectedScanlator.toLowerCase();
      }
      if (!showBlockedHere && blockedSet.has(sc)) {
        return false;
      }
      return true;
    });
  }, [chapters, selectedScanlator, showBlockedHere, blockedSet]);

  const hiddenByBlockCount = useMemo(() => {
    if (selectedScanlator || showBlockedHere) return 0;
    return chapters.length - visibleChaptersByScanlator.length;
  }, [chapters.length, visibleChaptersByScanlator.length, selectedScanlator, showBlockedHere]);

  const earliestChapter = useMemo(() => {
    if (!visibleChaptersByScanlator.length) return null;
    return [...visibleChaptersByScanlator].sort((a, b) => {
      const na = parseFloat(a.number);
      const nb = parseFloat(b.number);
      if (!Number.isNaN(na) && !Number.isNaN(nb)) return na - nb;
      return a.number.localeCompare(b.number);
    })[0];
  }, [visibleChaptersByScanlator]);

  const bookmarkedSet = useMemo(() => new Set(bookmarkedChapterIds), [bookmarkedChapterIds]);
  const readSet = useMemo(() => new Set(libEntry?.readChapterIds ?? []), [libEntry?.readChapterIds]);

  const releasePrediction = useMemo(
    () => (series.status === 'ongoing' ? predictNextRelease(series.id, chapters) : null),
    [series.id, series.status, chapters],
  );

  const sortedChapters = useMemo(() => {
    const q = chapterQuery.trim().toLowerCase();
    let filtered = q
      ? visibleChaptersByScanlator.filter(
          (c) =>
            c.number.toLowerCase().includes(q) ||
            c.title.toLowerCase().includes(q) ||
            (c.scanlator?.toLowerCase().includes(q) ?? false),
        )
      : [...visibleChaptersByScanlator];

    if (chapterFilter === 'unread') {
      filtered = filtered.filter((c) => !readSet.has(c.id));
    } else if (chapterFilter === 'bookmarked') {
      filtered = filtered.filter((c) => bookmarkedSet.has(c.id));
    } else if (chapterFilter === 'offline') {
      filtered = filtered.filter((c) => Boolean(offlineChapters[c.id]));
    }

    filtered.sort((a, b) => {
      const na = parseFloat(a.number);
      const nb = parseFloat(b.number);
      const diff =
        !Number.isNaN(na) && !Number.isNaN(nb) ? na - nb : a.number.localeCompare(b.number);
      if (diff !== 0) return sortDesc ? -diff : diff;
      const aPref = preferredSet.has((a.scanlator || '').toLowerCase()) ? 1 : 0;
      const bPref = preferredSet.has((b.scanlator || '').toLowerCase()) ? 1 : 0;
      return bPref - aPref;
    });
    return filtered;
  }, [
    visibleChaptersByScanlator,
    sortDesc,
    chapterQuery,
    chapterFilter,
    readSet,
    bookmarkedSet,
    offlineChapters,
    preferredSet,
  ]);

  // Clean reader chapter sequence respecting active scanlator or preferred/blocked groups
  const buildReaderSequence = (clickedChapter: Chapter): Chapter[] => {
    const seq = dedupeChaptersForReader(
      chapters,
      settings.preferredScanlators || [],
      showBlockedHere ? [] : settings.blockedScanlators || [],
      selectedScanlator,
    );
    // Ensure the exact clicked chapter release is used for its chapter number
    const hasExact = seq.some((c) => c.id === clickedChapter.id);
    if (hasExact) return seq;
    const replaced = seq.filter((c) => c.number !== clickedChapter.number);
    replaced.push(clickedChapter);
    replaced.sort((a, b) => {
      const na = parseFloat(a.number);
      const nb = parseFloat(b.number);
      if (!Number.isNaN(na) && !Number.isNaN(nb)) return na - nb;
      return a.number.localeCompare(b.number);
    });
    return replaced;
  };

  const resumeChapter = useMemo(() => {
    if (!visibleChaptersByScanlator.length) return null;
    if (libEntry?.lastChapterId) {
      const found = visibleChaptersByScanlator.find((c) => c.id === libEntry.lastChapterId);
      if (found) return found;
    }
    return earliestChapter ?? visibleChaptersByScanlator[0];
  }, [visibleChaptersByScanlator, libEntry?.lastChapterId, earliestChapter]);

  const dedupedAscChapters = useMemo(() => {
    return dedupeChaptersForReader(
      visibleChaptersByScanlator,
      settings.preferredScanlators || [],
      showBlockedHere ? [] : settings.blockedScanlators || [],
      selectedScanlator,
    );
  }, [
    visibleChaptersByScanlator,
    settings.preferredScanlators,
    settings.blockedScanlators,
    showBlockedHere,
    selectedScanlator,
  ]);

  // Anchor chapter for "From Read Chapter Onwards" — uses highest read chapter or last opened chapter
  const readAnchorChapter = useMemo(() => {
    if (!dedupedAscChapters.length) return null;
    let best: Chapter | null = null;
    let bestNum = -Infinity;
    for (const ch of dedupedAscChapters) {
      const isMatch = readSet.has(ch.id) || libEntry?.lastChapterId === ch.id;
      if (!isMatch) continue;
      const n = parseFloat(ch.number);
      const score = Number.isNaN(n) ? 0 : n;
      if (!best || score >= bestNum) {
        best = ch;
        bestNum = score;
      }
    }
    return best;
  }, [dedupedAscChapters, readSet, libEntry?.lastChapterId]);

  const downloadedCount = useMemo(
    () => chapters.filter((c) => Boolean(offlineChapters[c.id])).length,
    [chapters, offlineChapters],
  );

  const handleJumpToChapterOne = () => {
    setChapterQuery('');
    setChapterFilter('all');
    if (sortDesc) {
      setSortDesc(false);
      window.setTimeout(() => {
        firstChapterRowRef.current?.scrollIntoView({behavior: 'smooth', block: 'center'});
      }, 60);
    } else {
      firstChapterRowRef.current?.scrollIntoView({behavior: 'smooth', block: 'center'});
    }
  };

  type BatchDownloadMode =
    | 'from_read_10'
    | 'from_read_25'
    | 'from_read_all'
    | 'from_ch1_25'
    | 'from_ch1_all'
    | 'from_custom'
    | 'unread'
    | 'bookmarked';

  const handleBatchDownload = async (mode: BatchDownloadMode, customStartNum?: number) => {
    setShowBatchMenu(false);
    if (downloadingAll || !dedupedAscChapters.length) return;

    const filterFromNumber = (startNum: number) =>
      dedupedAscChapters.filter((c) => {
        if (offlineChapters[c.id]) return false;
        const n = parseFloat(c.number);
        return Number.isNaN(n) ? true : n >= startNum;
      });

    let targets: Chapter[] = [];
    if (mode === 'from_read_10' || mode === 'from_read_25' || mode === 'from_read_all') {
      const anchor = readAnchorChapter ?? resumeChapter ?? dedupedAscChapters[0];
      const anchorNum = anchor ? parseFloat(anchor.number) : 1;
      const fromAnchor = Number.isNaN(anchorNum)
        ? dedupedAscChapters.filter((c) => !offlineChapters[c.id])
        : filterFromNumber(anchorNum);
      if (mode === 'from_read_10') {
        targets = fromAnchor.slice(0, 10);
      } else if (mode === 'from_read_25') {
        targets = fromAnchor.slice(0, 25);
      } else {
        targets = fromAnchor;
      }
    } else if (mode === 'from_ch1_25') {
      targets = filterFromNumber(1).slice(0, 25);
    } else if (mode === 'from_ch1_all') {
      targets = filterFromNumber(0);
    } else if (mode === 'from_custom') {
      const parsed =
        typeof customStartNum === 'number' && Number.isFinite(customStartNum)
          ? customStartNum
          : parseFloat(customStartChapter.trim());
      if (Number.isNaN(parsed)) {
        notify('Enter a valid chapter number to start from.', 'error');
        return;
      }
      targets = filterFromNumber(parsed);
    } else if (mode === 'unread') {
      targets = dedupedAscChapters.filter((c) => !readSet.has(c.id) && !offlineChapters[c.id]);
    } else if (mode === 'bookmarked') {
      targets = dedupedAscChapters.filter((c) => bookmarkedSet.has(c.id) && !offlineChapters[c.id]);
    }

    if (targets.length === 0) {
      notify('All matching chapters are already downloaded.');
      return;
    }

    cancelBatchRef.current = false;
    setDownloadingAll(true);
    setBatchProgress({done: 0, total: targets.length, currentNum: targets[0].number});
    let completed = 0;
    try {
      for (const ch of targets) {
        if (cancelBatchRef.current) break;
        if (mountedRef.current) {
          setBatchProgress({done: completed, total: targets.length, currentNum: ch.number});
        }
        await downloadChapter(series, ch, {silent: true});
        completed += 1;
        if (mountedRef.current) {
          setBatchProgress({done: completed, total: targets.length, currentNum: ch.number});
        }
      }
      if (cancelBatchRef.current) {
        notify(`Stopped batch download (${completed}/${targets.length} saved).`);
      } else {
        notify(`Downloaded ${completed} chapter${completed === 1 ? '' : 's'} for offline reading!`, 'success');
      }
    } finally {
      if (mountedRef.current) {
        setDownloadingAll(false);
        setBatchProgress(null);
      }
      cancelBatchRef.current = false;
    }
  };

  // Toggle read/unread for a chapter AND auto-sync duplicate scanlator chapters of the same number
  const handleToggleChapterRead = (ch: Chapter) => {
    const currentlyRead = readSet.has(ch.id);
    const sameNumberIds = chapters
      .filter((c) => c.number.trim() === ch.number.trim())
      .map((c) => c.id);
    const ids = sameNumberIds.length > 0 ? sameNumberIds : [ch.id];
    void bulkMarkChaptersRead(series, ids, !currentlyRead, visibleChaptersByScanlator.length);
  };

  // Mark this chapter and all earlier chapters as read
  const handleMarkPreviousRead = (ch: Chapter) => {
    const targetNum = parseFloat(ch.number);
    const prevIds = chapters
      .filter((c) => {
        const n = parseFloat(c.number);
        if (!Number.isNaN(targetNum) && !Number.isNaN(n)) return n <= targetNum;
        return c.number.localeCompare(ch.number) <= 0;
      })
      .map((c) => c.id);
    void bulkMarkChaptersRead(series, prevIds, true, visibleChaptersByScanlator.length);
    notify(`Marked through Ch. ${ch.number} as read.`, 'success');
  };

  // 1-Tap Source Migration search strictly across user-installed enabled sources
  const handleOpenSourceMigration = async (forceOpen = false) => {
    if (!forceOpen && migrateOpen) {
      setMigrateOpen(false);
      return;
    }
    setMigrateOpen(true);

    const altMap = new Map<string, {id: string; name: string}>();
    for (const ext of extensions) {
      if (ext.enabled && ext.type !== 'local' && ext.id !== series.sourceId && !altMap.has(ext.id)) {
        altMap.set(ext.id, {id: ext.id, name: ext.name});
      }
    }
    const altSources = Array.from(altMap.values());
    if (altSources.length === 0) {
      notify('Enable another source in Sources tab to migrate this title.', 'error');
      return;
    }
    setMigratingSearch(true);
    setMigrationCandidates([]);
    try {
      const results: Array<{series: Series; sourceName: string; chapters: Chapter[]}> = [];
      const searchTerm = getDisplayTitle(series, true);
      await Promise.allSettled(
        altSources.slice(0, 6).map(async (ext) => {
          const adapter = resolveAdapter(ext.id, extensions);
          const found = await adapter.search({
            query: searchTerm,
            author: '',
            genres: [],
            format: 'all',
            sourceId: ext.id,
          });
          for (const candidate of found.slice(0, 2)) {
            let candChs: Chapter[] = [];
            try {
              candChs = await adapter.getChapters(candidate.id);
            } catch {
              // Keep candidate even if chapter prefetch fails
            }
            results.push({series: candidate, sourceName: ext.name, chapters: candChs});
          }
        }),
      );
      // Prioritize sources that actually include Chapter 1, then by total chapter count
      results.sort((a, b) => {
        const aHasCh1 = a.chapters.some((c) => {
          const n = parseFloat(c.number);
          return !Number.isNaN(n) && n <= 1;
        });
        const bHasCh1 = b.chapters.some((c) => {
          const n = parseFloat(c.number);
          return !Number.isNaN(n) && n <= 1;
        });
        if (aHasCh1 !== bHasCh1) return aHasCh1 ? -1 : 1;
        return b.chapters.length - a.chapters.length;
      });
      setMigrationCandidates(results);
    } finally {
      setMigratingSearch(false);
    }
  };

  const handleConfirmMigration = async (candidate: {
    series: Series;
    sourceName: string;
    chapters: Chapter[];
  }) => {
    setMigratingId(candidate.series.id);
    try {
      await migrateLibrarySeries(series.id, candidate.series, {
        newChapters: candidate.chapters,
      });
      setMigrateOpen(false);
      onMigratedSeries?.(candidate.series);
    } finally {
      setMigratingId(null);
    }
  };

  return (
    <motion.div
      initial={{opacity: 0}}
      animate={{opacity: 1}}
      exit={{opacity: 0}}
      transition={MAC_BACKDROP_TRANSITION}
      className="fixed inset-0 z-40 flex items-end sm:items-center justify-center bg-black/80"
      onClick={onClose}
    >
      <motion.div
        {...macMotion}
        onClick={(e) => e.stopPropagation()}
        className="liquid-glass-modal flex h-[92dvh] sm:h-[86vh] w-full max-w-4xl flex-col overflow-hidden rounded-t-3xl sm:rounded-3xl will-change-transform"
      >
        {/* Top Modal Bar */}
        <div className="flex items-center justify-between gap-3 border-b border-white/10 px-5 py-3.5 shrink-0">
          <div className="min-w-0">
            <p className="truncate text-xs text-[#94A3B8]">
              {sourceName} · {series.format === 'manhwa' ? 'Manhwa' : 'Manga'} ·{' '}
              <span className="capitalize">{series.status}</span>
            </p>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {secondaryTitle && (
              <button
                type="button"
                onClick={() =>
                  void updateSettings({preferEnglishTitles: !settings.preferEnglishTitles})
                }
                title="Switch between English and Japanese/Korean titles"
                className="liquid-glass-subtle inline-flex min-h-[36px] items-center gap-1.5 rounded-xl px-2.5 text-[11px] font-semibold text-[#CBD5E1] hover:text-white transition-colors whitespace-nowrap"
              >
                <Languages className="h-3.5 w-3.5 text-[#E4E4E7]" />
                <span>{settings.preferEnglishTitles ? 'EN' : 'JP · KR'}</span>
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Close details"
              className="flex min-h-[44px] min-w-[44px] -mr-2 items-center justify-center rounded-xl text-[#94A3B8] hover:bg-white/8 hover:text-white transition-colors"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        {/* Scrollable Content (min-h-0 guarantees smooth scroll all the way down to Chapter 1) */}
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 py-6 pb-12 sm:px-7">
          <div className="grid grid-cols-1 gap-6 sm:grid-cols-[176px_1fr]">
            <button
              type="button"
              onClick={() => setHdCoverOpen(true)}
              onContextMenu={(e) => {
                e.preventDefault();
                setCopyMenuOpen(true);
              }}
              aria-label={`View full-size cover for ${displayTitle}`}
              className="group relative aspect-[3/4] w-36 sm:w-44 rounded-2xl border border-white/12 shadow-[0_18px_36px_rgba(0,0,0,0.75)] mx-auto sm:mx-0 overflow-hidden cursor-zoom-in focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/40"
            >
              <CoverImage
                src={series.coverUrl}
                alt={displayTitle}
                priority
                className="h-full w-full"
              />
            </button>

            <div className="flex flex-col">
              <div
                {...titleLongPress.bind}
                aria-label={`${displayTitle} — hold to copy or share`}
                className="cursor-pointer rounded-xl -mx-1.5 px-1.5 py-0.5 transition-colors active:bg-white/[0.05]"
              >
                <h2 className="text-2xl font-bold tracking-tight text-[#F5F7FA]">{displayTitle}</h2>
                {secondaryTitle && (
                  <p className="mt-1 text-xs text-[#64748B]">{secondaryTitle}</p>
                )}
              </div>
              <p className="mt-1.5 text-sm text-[#94A3B8]">
                {series.author}
                {series.artist && series.artist !== series.author ? ` · Art: ${series.artist}` : ''}
                {series.year ? ` · ${series.year}` : ''}
              </p>

              {/* Unboxed Genre Metadata + Smart Release Cadence Prediction */}
              <p className="mt-2 text-xs text-[#64748B]">{series.genres.join(' · ')}</p>
              {releasePrediction && (
                <p className="mt-1.5 inline-flex items-center gap-1.5 text-xs text-[#D4D4D8]">
                  <CalendarClock className="h-3.5 w-3.5 text-[#A1A1AA] shrink-0" />
                  <span>{formatReleasePredictionLabel(releasePrediction)}</span>
                  <span className="font-mono text-[11px] text-[#71717A] tabular-nums">
                    (~{releasePrediction.medianIntervalDays}d cadence)
                  </span>
                </p>
              )}

              <p
                {...titleLongPress.bind}
                className="mt-4 text-sm leading-relaxed text-[#CBD5E1]"
              >
                {series.synopsis}
              </p>

              {/* Primary & Utility Actions */}
              <div className="mt-5 flex flex-wrap items-center gap-2.5">
                <motion.button
                  type="button"
                  whileTap={{scale: 0.97}}
                  disabled={!resumeChapter}
                  onClick={() => {
                    if (!resumeChapter) return;
                    onOpenReader(
                      series,
                      buildReaderSequence(resumeChapter),
                      resumeChapter.id,
                      libEntry?.lastChapterId === resumeChapter.id ? libEntry.lastPage : 0,
                    );
                  }}
                  className="liquid-glass-accent inline-flex min-h-[44px] max-w-full min-w-0 items-center justify-center gap-2 rounded-xl px-5 text-sm font-semibold text-white disabled:opacity-40 whitespace-nowrap"
                >
                  <Play className="h-4 w-4 shrink-0 fill-current" />
                  <span className="liquid-btn-glow truncate">
                    {libEntry?.lastChapterNumber
                      ? `Continue Ch. ${libEntry.lastChapterNumber}`
                      : resumeChapter
                        ? `Start Ch. ${resumeChapter.number}`
                        : 'Loading...'}
                  </span>
                </motion.button>

                <motion.button
                  type="button"
                  whileTap={{scale: 0.97}}
                  onClick={() =>
                    inLibrary
                      ? void removeFromLibrary(series.id)
                      : void addOrUpdateLibrary(series, {
                          shelf: 'reading',
                          totalChapters: visibleChaptersByScanlator.length,
                        })
                  }
                  className={`liquid-glass-subtle inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl px-4 text-sm font-medium transition-colors whitespace-nowrap ${
                    inLibrary
                      ? 'border-white/30 text-white'
                      : 'text-[#F4F4F5]'
                  }`}
                >
                  {inLibrary ? (
                    <BookmarkCheck className="h-4 w-4 shrink-0" />
                  ) : (
                    <Bookmark className="h-4 w-4 shrink-0" />
                  )}
                  <span className="liquid-btn-glow">
                    {inLibrary ? 'In Library' : 'Add to Library'}
                  </span>
                </motion.button>

                <button
                  type="button"
                  onClick={() => void toggleFavorite(series)}
                  aria-label="Toggle favorite"
                  className={`liquid-glass-subtle flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl transition-colors ${
                    libEntry?.isFavorite
                      ? 'border-white/35 text-white'
                      : 'text-[#A1A1AA] hover:text-white'
                  }`}
                >
                  <Heart className={`h-4 w-4 ${libEntry?.isFavorite ? 'fill-current' : ''}`} />
                </button>

                <button
                  type="button"
                  onClick={() => void toggleSeriesAlerts(series)}
                  aria-label="Toggle new chapter release alerts"
                  className={`liquid-glass-subtle flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl transition-colors ${
                    libEntry?.notificationsEnabled
                      ? 'border-white/30 text-white'
                      : 'text-[#A1A1AA] hover:text-white'
                  }`}
                >
                  {libEntry?.notificationsEnabled ? (
                    <Bell className="h-4 w-4" />
                  ) : (
                    <BellOff className="h-4 w-4" />
                  )}
                </button>

                <button
                  type="button"
                  onClick={() => setNotesOpen((v) => !v)}
                  aria-label="Personal series notes"
                  title="Personal series notes"
                  className={`liquid-glass-subtle inline-flex min-h-[44px] items-center gap-1.5 rounded-xl px-3 text-xs font-medium transition-colors ${
                    notesOpen || seriesNote.trim()
                      ? 'border-white/30 text-white'
                      : 'text-[#A1A1AA] hover:text-white'
                  }`}
                >
                  <FileText className="h-4 w-4" />
                  <span className="liquid-btn-glow hidden sm:inline">Notes</span>
                </button>

                {series.sourceId !== 'local' && (
                  <button
                    type="button"
                    onClick={() => void handleOpenSourceMigration()}
                    aria-label="Migrate to another source"
                    title="Migrate title to another source"
                    className={`liquid-glass-subtle inline-flex min-h-[44px] items-center gap-1.5 rounded-xl px-3 text-xs font-medium transition-colors ${
                      migrateOpen
                        ? 'border-white/30 text-white'
                        : 'text-[#A1A1AA] hover:text-white'
                    }`}
                  >
                    <Repeat className="h-4 w-4" />
                    <span className="liquid-btn-glow hidden sm:inline">Migrate</span>
                  </button>
                )}
              </div>

              {/* Shelf & Score Selector */}
              {inLibrary && (
                <div className="mt-4 flex flex-wrap items-center gap-2">
                  <div className="flex flex-wrap items-center gap-1.5">
                    {SHELVES.map((s) => (
                      <button
                        key={s.value}
                        type="button"
                        onClick={() => void setSeriesShelf(series, s.value)}
                        className={`inline-flex min-h-[36px] items-center justify-center rounded-xl px-3 text-xs font-medium transition-colors whitespace-nowrap ${
                          libEntry?.shelf === s.value
                            ? 'liquid-glass-accent text-white font-semibold'
                            : 'liquid-glass-subtle text-[#A1A1AA] hover:text-white'
                        }`}
                      >
                        <span className="liquid-btn-glow">{s.label}</span>
                      </button>
                    ))}
                  </div>

                  <label className="inline-flex min-h-[36px] items-center justify-center gap-1.5 rounded-xl border border-white/10 bg-white/[0.05] px-3 text-xs text-[#CBD5E1] cursor-pointer">
                    <Star
                      className={`h-3.5 w-3.5 shrink-0 ${
                        (libEntry?.rating ?? 0) > 0
                          ? 'text-white fill-white'
                          : 'text-[#71717A]'
                      }`}
                    />
                    <select
                      aria-label="My score out of 10"
                      value={libEntry?.rating ?? 0}
                      onChange={(e) => void setSeriesRating(series, Number(e.target.value))}
                      className="appearance-none bg-transparent text-center font-mono text-xs text-[#F5F7FA] focus:outline-none cursor-pointer"
                    >
                      <option value={0} className="bg-[#0B0D12]">
                        Score —
                      </option>
                      {[10, 9, 8, 7, 6, 5, 4, 3, 2, 1].map((n) => (
                        <option key={n} value={n} className="bg-[#0B0D12]">
                          {n}/10
                        </option>
                      ))}
                    </select>
                  </label>
                </div>
              )}

              {/* Collapsible Personal Series Notes */}
              <AnimatePresence initial={false}>
                {notesOpen && (
                  <motion.div
                    initial={{opacity: 0, height: 0}}
                    animate={{opacity: 1, height: 'auto'}}
                    exit={{opacity: 0, height: 0}}
                    transition={{duration: 0.2, ease: EASE_FLOW}}
                    className="overflow-hidden"
                  >
                    <div className="mt-4 rounded-2xl border border-white/10 bg-white/[0.03] p-3.5 space-y-2">
                      <div className="flex items-center justify-between">
                        <p className="text-xs font-semibold text-[#F4F4F5]">Personal Series Notes</p>
                        <span className="font-mono text-[10px] text-[#71717A]">Saved automatically</span>
                      </div>
                      <textarea
                        rows={3}
                        value={seriesNote}
                        onChange={(e) => {
                          setSeriesNoteState(e.target.value);
                          setSeriesNote(series.id, e.target.value);
                        }}
                        placeholder="Track character names, arc reminders, or where you paused..."
                        className="w-full rounded-xl border border-white/10 bg-black/40 p-2.5 text-xs text-[#F4F4F5] placeholder-[#71717A] focus:border-white/30 focus:outline-none resize-y"
                      />
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>

              {/* 1-Tap Source Migration Finder */}
              <AnimatePresence initial={false}>
                {migrateOpen && (
                  <motion.div
                    initial={{opacity: 0, height: 0}}
                    animate={{opacity: 1, height: 'auto'}}
                    exit={{opacity: 0, height: 0}}
                    transition={{duration: 0.22, ease: EASE_FLOW}}
                    className="overflow-hidden"
                  >
                    <div className="mt-4 rounded-2xl border border-white/12 bg-white/[0.04] p-4 space-y-3">
                      <div className="flex items-center justify-between">
                        <div>
                          <p className="text-xs font-semibold text-[#F5F7FA]">
                            Migrate to Another Source
                          </p>
                          <p className="text-[11px] text-[#94A3B8]">
                            Transfers your shelf, favorite, rating, notes, and chapter progress.
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => setMigrateOpen(false)}
                          className="text-xs text-[#94A3B8] hover:text-white"
                        >
                          Close
                        </button>
                      </div>

                      {migratingSearch ? (
                        <div className="flex items-center gap-2 py-3 text-xs text-[#A1A1AA]">
                          <div className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-white/20 border-t-white" />
                          <span>Searching other enabled sources...</span>
                        </div>
                      ) : migrationCandidates.length === 0 ? (
                        <p className="py-2 text-xs text-[#94A3B8]">
                          No alternate matches found across your enabled extensions.
                        </p>
                      ) : (
                        <div className="divide-y divide-white/8 max-h-56 overflow-y-auto">
                          {migrationCandidates.map((cand) => {
                            const minCh = cand.chapters.reduce<number | null>((acc, c) => {
                              const n = parseFloat(c.number);
                              if (Number.isNaN(n)) return acc;
                              return acc === null || n < acc ? n : acc;
                            }, null);
                            return (
                              <div
                                key={`${cand.series.sourceId}_${cand.series.id}`}
                                className="flex items-center justify-between gap-3 py-2.5"
                              >
                                <div className="min-w-0">
                                  <p className="truncate text-xs font-semibold text-[#F4F4F5]">
                                    {getDisplayTitle(cand.series, settings.preferEnglishTitles)}
                                  </p>
                                  <p className="text-[11px] text-[#A1A1AA]">
                                    {cand.sourceName} ·{' '}
                                    <span className="font-mono tabular-nums">
                                      {cand.chapters.length} chapters
                                      {minCh !== null ? ` · starts Ch. ${minCh}` : ''}
                                    </span>
                                  </p>
                                </div>
                                <button
                                  type="button"
                                  disabled={migratingId === cand.series.id}
                                  onClick={() => void handleConfirmMigration(cand)}
                                  className="liquid-glass-accent shrink-0 min-h-[34px] rounded-xl px-3 text-xs font-semibold text-white disabled:opacity-50"
                                >
                                  {migratingId === cand.series.id ? 'Migrating...' : 'Switch'}
                                </button>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>

              {/* Missing Chapter 1 Auto-Recovery Notice */}
              {!loadingChapters &&
                series.sourceId !== 'local' &&
                earliestChapter &&
                !Number.isNaN(parseFloat(earliestChapter.number)) &&
                parseFloat(earliestChapter.number) > 1.5 && (
                  <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-white/12 bg-white/[0.04] px-3.5 py-2.5">
                    <p className="text-xs text-[#D4D4D8]">
                      Starts at <span className="font-mono font-semibold text-white">Ch. {earliestChapter.number}</span> on {sourceName}. Check another installed source to see if earlier chapters are available.
                    </p>
                    <button
                      type="button"
                      onClick={() => void handleOpenSourceMigration(true)}
                      className="liquid-glass-subtle inline-flex min-h-[34px] items-center gap-1.5 rounded-xl px-3 text-xs font-semibold text-white whitespace-nowrap"
                    >
                      <Repeat className="h-3.5 w-3.5" />
                      <span className="liquid-btn-glow">Find Ch. 1</span>
                    </button>
                  </div>
                )}
            </div>
          </div>

          {/* Saved Page Moment Pins */}
          {pageMoments.length > 0 && (
            <div className="mt-6 rounded-2xl border border-white/10 bg-white/[0.03] px-4 py-3 space-y-2">
              <p className="text-xs font-semibold text-[#E4E4E7] flex items-center gap-1.5">
                <Bookmark className="h-3.5 w-3.5" />
                <span>Pinned Panel Moments ({pageMoments.length})</span>
              </p>
              <div className="flex flex-wrap gap-2">
                {pageMoments.map((pin) => {
                  const targetCh = chapters.find((c) => c.id === pin.chapterId);
                  return (
                    <div
                      key={pin.id}
                      className="inline-flex items-center gap-1 rounded-xl border border-white/10 bg-white/[0.04] pl-3 pr-1.5 py-1 text-xs"
                    >
                      <button
                        type="button"
                        onClick={() => {
                          if (!targetCh) return;
                          onOpenReader(series, buildReaderSequence(targetCh), targetCh.id, pin.pageIndex);
                        }}
                        className="font-mono text-[#F4F4F5] hover:underline tabular-nums"
                      >
                        Ch. {pin.chapterNumber} · Pg {pin.pageIndex + 1}
                      </button>
                      <button
                        type="button"
                        aria-label="Remove pinned moment"
                        onClick={() => setPageMoments(removePageMoment(series.id, pin.id))}
                        className="p-1 text-[#71717A] hover:text-white"
                      >
                        <X className="h-3 w-3" />
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Chapters Header, Scanlator Filter & Quick Navigation */}
          <div className="mt-8 space-y-3 border-b border-white/10 pb-3.5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-base font-semibold text-[#F5F7FA]">
                  Chapters{' '}
                  <span className="font-mono text-sm font-normal text-[#94A3B8] tabular-nums">
                    ({sortedChapters.length})
                  </span>
                </h3>
                {downloadedCount > 0 && (
                  <p className="text-xs text-[#D4D4D8]">
                    {downloadedCount} downloaded for offline reading
                  </p>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {scanlatorGroups.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setShowScanlatorManager((v) => !v)}
                    className={`inline-flex min-h-[40px] items-center gap-1.5 rounded-xl px-3 text-xs font-medium transition-colors whitespace-nowrap ${
                      showScanlatorManager || selectedScanlator || hiddenByBlockCount > 0
                        ? 'liquid-chip-active'
                        : 'liquid-glass-subtle text-[#D4D4D8] hover:text-white'
                    }`}
                  >
                    <Filter className="h-3.5 w-3.5" />
                    <span>
                      Scanlators{' '}
                      <span className="font-mono tabular-nums opacity-80">
                        ({scanlatorGroups.length})
                      </span>
                    </span>
                  </button>
                )}
                {earliestChapter && (
                  <button
                    type="button"
                    onClick={handleJumpToChapterOne}
                    className="liquid-glass-subtle inline-flex min-h-[40px] items-center gap-1.5 rounded-xl px-3 text-xs font-medium text-[#D4D4D8] hover:text-white transition-colors whitespace-nowrap"
                  >
                    <ArrowDownToLine className="h-3.5 w-3.5 text-[#E4E4E7]" />
                    <span>Ch. {earliestChapter.number}</span>
                  </button>
                )}
                <div className="relative">
                  <button
                    type="button"
                    disabled={!visibleChaptersByScanlator.length}
                    onClick={() => {
                      if (downloadingAll) {
                        cancelBatchRef.current = true;
                      } else {
                        if (!customStartChapter && readAnchorChapter) {
                          setCustomStartChapter(readAnchorChapter.number);
                        }
                        setShowBatchMenu((v) => !v);
                      }
                    }}
                    className={`inline-flex min-h-[40px] items-center gap-1.5 rounded-xl px-3.5 text-xs font-medium disabled:opacity-40 transition-colors whitespace-nowrap ${
                      downloadingAll
                        ? 'liquid-chip-active'
                        : 'liquid-glass-subtle text-[#F4F4F5]'
                    }`}
                  >
                    <Download className="h-3.5 w-3.5 text-[#E4E4E7]" />
                    <span>
                      {downloadingAll && batchProgress
                        ? `Stop (${batchProgress.done}/${batchProgress.total})`
                        : 'Download'}
                    </span>
                  </button>
                  {showBatchMenu && !downloadingAll && (
                    <div className="liquid-glass-modal absolute right-0 top-11 z-30 w-72 rounded-2xl p-2 shadow-2xl space-y-1.5">
                      {readAnchorChapter && (
                        <div className="space-y-0.5 pb-1.5 border-b border-white/10">
                          <p className="px-2.5 pt-1 text-[10px] font-semibold uppercase tracking-wider text-[#A1A1AA]">
                            From Read Progress (Ch. {readAnchorChapter.number})
                          </p>
                          <button
                            type="button"
                            onClick={() => void handleBatchDownload('from_read_all')}
                            className="flex min-h-[36px] w-full items-center justify-between rounded-xl px-2.5 text-left text-xs font-semibold text-white bg-white/[0.06] hover:bg-white/14 transition-colors"
                          >
                            <span>Ch. {readAnchorChapter.number} Onwards (All)</span>
                          </button>
                          <div className="grid grid-cols-2 gap-1 pt-0.5">
                            <button
                              type="button"
                              onClick={() => void handleBatchDownload('from_read_10')}
                              className="flex min-h-[34px] items-center justify-center rounded-xl px-2 text-xs font-medium text-[#E4E4E7] hover:bg-white/10 hover:text-white transition-colors"
                            >
                              Next 10 from {readAnchorChapter.number}
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleBatchDownload('from_read_25')}
                              className="flex min-h-[34px] items-center justify-center rounded-xl px-2 text-xs font-medium text-[#E4E4E7] hover:bg-white/10 hover:text-white transition-colors"
                            >
                              Next 25 from {readAnchorChapter.number}
                            </button>
                          </div>
                        </div>
                      )}

                      <div className="space-y-0.5 pb-1.5 border-b border-white/10">
                        <p className="px-2.5 pt-0.5 text-[10px] font-semibold uppercase tracking-wider text-[#A1A1AA]">
                          From Beginning
                        </p>
                        <button
                          type="button"
                          onClick={() => void handleBatchDownload('from_ch1_all')}
                          className="flex min-h-[36px] w-full items-center rounded-xl px-2.5 text-left text-xs font-medium text-[#E4E4E7] hover:bg-white/10 hover:text-white transition-colors"
                        >
                          From Ch. {earliestChapter?.number ?? '1'} Onwards (All)
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleBatchDownload('from_ch1_25')}
                          className="flex min-h-[36px] w-full items-center rounded-xl px-2.5 text-left text-xs font-medium text-[#E4E4E7] hover:bg-white/10 hover:text-white transition-colors"
                        >
                          From Ch. {earliestChapter?.number ?? '1'} · First 25
                        </button>
                      </div>

                      <div className="space-y-1.5 pb-1.5 border-b border-white/10 px-1.5">
                        <p className="px-1 pt-0.5 text-[10px] font-semibold uppercase tracking-wider text-[#A1A1AA]">
                          Start From Chapter # Onwards
                        </p>
                        <div className="flex items-center gap-1.5">
                          <input
                            type="number"
                            inputMode="decimal"
                            min={0}
                            value={customStartChapter}
                            onChange={(e) => setCustomStartChapter(e.target.value)}
                            placeholder={readAnchorChapter?.number ?? '80'}
                            className="h-9 w-full rounded-xl border border-white/12 bg-black/50 px-2.5 font-mono text-xs text-white placeholder:text-[#71717A] focus:border-white/30 focus:outline-none"
                          />
                          <button
                            type="button"
                            onClick={() => void handleBatchDownload('from_custom')}
                            className="h-9 shrink-0 rounded-xl bg-white px-3 text-xs font-semibold text-black hover:bg-white/90 transition-colors"
                          >
                            Download
                          </button>
                        </div>
                      </div>

                      <div className="grid grid-cols-2 gap-1">
                        <button
                          type="button"
                          onClick={() => void handleBatchDownload('unread')}
                          className="flex min-h-[34px] items-center justify-center rounded-xl px-2 text-xs font-medium text-[#E4E4E7] hover:bg-white/10 hover:text-white transition-colors"
                        >
                          All Unread
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleBatchDownload('bookmarked')}
                          className="flex min-h-[34px] items-center justify-center rounded-xl px-2 text-xs font-medium text-[#E4E4E7] hover:bg-white/10 hover:text-white transition-colors"
                        >
                          Bookmarked
                        </button>
                      </div>
                    </div>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => setSortDesc((v) => !v)}
                  className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-white/12 bg-white/[0.05] px-3 text-xs font-medium text-[#94A3B8] hover:text-white transition-colors whitespace-nowrap"
                >
                  <ArrowDownUp className="h-3.5 w-3.5" />
                  <span>{sortDesc ? 'Newest' : 'Oldest'}</span>
                </button>
              </div>
            </div>

            {batchProgress && (
              <div className="liquid-glass-subtle rounded-2xl px-3.5 py-2.5 flex items-center justify-between gap-3">
                <div className="min-w-0 flex-1 space-y-1.5">
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="font-medium text-white truncate">
                      Downloading Ch. {batchProgress.currentNum}…
                    </span>
                    <span className="font-mono text-[11px] text-[#A1A1AA] tabular-nums shrink-0">
                      {batchProgress.done} / {batchProgress.total}
                    </span>
                  </div>
                  <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/10">
                    <div
                      className="h-full rounded-full bg-white transition-all duration-200"
                      style={{
                        width: `${Math.min(
                          100,
                          Math.round((batchProgress.done / Math.max(1, batchProgress.total)) * 100),
                        )}%`,
                      }}
                    />
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    cancelBatchRef.current = true;
                  }}
                  className="min-h-[32px] shrink-0 rounded-xl border border-white/15 bg-white/10 px-3 text-xs font-semibold text-white hover:bg-white/20 transition-colors"
                >
                  Stop
                </button>
              </div>
            )}

            {/* Chapter Filter Chips (All / Unread / Bookmarked / Offline) */}
            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  ['all', 'All'],
                  ['unread', 'Unread'],
                  ['bookmarked', `Bookmarked${bookmarkedChapterIds.length ? ` (${bookmarkedChapterIds.length})` : ''}`],
                  ['offline', `Offline${downloadedCount ? ` (${downloadedCount})` : ''}`],
                ] as const
              ).map(([val, label]) => (
                <button
                  key={val}
                  type="button"
                  onClick={() => setChapterFilter(val)}
                  className={`min-h-[32px] rounded-xl px-3 text-xs font-medium transition-colors whitespace-nowrap ${
                    chapterFilter === val
                      ? 'bg-white text-black'
                      : 'bg-white/[0.04] text-[#A1A1AA] hover:text-white'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            {/* Inline Quick Scanlator Switcher when multiple scanlators exist */}
            {scanlatorGroups.length > 1 && (
              <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pt-0.5">
                <button
                  type="button"
                  onClick={() => setSelectedScanlator(null)}
                  className={`min-h-[34px] rounded-xl px-3 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                    selectedScanlator === null
                      ? 'liquid-glass-accent text-white'
                      : 'bg-white/[0.05] text-[#94A3B8] hover:text-white'
                  }`}
                >
                  All Scanlators
                </button>
                {scanlatorGroups
                  .filter((g) => !g.isBlocked || showBlockedHere)
                  .map((group) => {
                    const active =
                      selectedScanlator?.toLowerCase() === group.name.toLowerCase();
                    return (
                      <button
                        key={group.name}
                        type="button"
                        onClick={() =>
                          setSelectedScanlator((prev) =>
                            prev?.toLowerCase() === group.name.toLowerCase() ? null : group.name,
                          )
                        }
                        className={`inline-flex min-h-[34px] items-center gap-1.5 rounded-xl px-3 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                          active
                            ? 'bg-white text-black'
                            : 'bg-white/[0.05] text-[#CBD5E1] hover:bg-white/[0.09] hover:text-white'
                        }`}
                      >
                        {group.isPreferred && (
                          <Star
                            className={`h-3 w-3 fill-current ${
                              active ? 'text-black' : 'text-white'
                            }`}
                          />
                        )}
                        <span>{group.name}</span>
                        <span className="font-mono text-[11px] tabular-nums opacity-70">
                          {group.count}
                        </span>
                      </button>
                    );
                  })}
              </div>
            )}

            {/* Expandable Scanlator Block / Prioritize Panel */}
            <AnimatePresence initial={false}>
              {showScanlatorManager && scanlatorGroups.length > 0 && (
                <motion.div
                  initial={{opacity: 0, height: 0}}
                  animate={{opacity: 1, height: 'auto'}}
                  exit={{opacity: 0, height: 0}}
                  transition={{duration: 0.22, ease: EASE_FLOW}}
                  className="overflow-hidden"
                >
                  <div className="liquid-glass-subtle rounded-2xl p-3.5 space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-xs font-semibold text-[#F5F7FA]">
                        Choose scanlators to use or filter out
                      </p>
                      <button
                        type="button"
                        onClick={() => setShowScanlatorManager(false)}
                        className="text-xs text-[#94A3B8] hover:text-white"
                      >
                        Done
                      </button>
                    </div>
                    <div className="divide-y divide-white/8">
                      {scanlatorGroups.map((group) => (
                        <div
                          key={group.name}
                          className="flex items-center justify-between gap-3 py-2 first:pt-0.5 last:pb-0.5"
                        >
                          <button
                            type="button"
                            onClick={() =>
                              setSelectedScanlator((prev) =>
                                prev?.toLowerCase() === group.name.toLowerCase()
                                  ? null
                                  : group.name,
                              )
                            }
                            className="min-w-0 flex-1 text-left"
                          >
                            <p
                              className={`truncate text-xs font-medium ${
                                group.isBlocked
                                  ? 'text-[#64748B] line-through'
                                  : 'text-[#F5F7FA]'
                              }`}
                            >
                              {group.name}
                            </p>
                            <p className="font-mono text-[11px] text-[#64748B] tabular-nums">
                              {group.count} {group.count === 1 ? 'chapter' : 'chapters'}
                              {group.isPreferred ? ' · Prioritized' : ''}
                              {group.isBlocked ? ' · Filtered out' : ''}
                            </p>
                          </button>

                          <div className="flex items-center gap-1.5 shrink-0">
                            <button
                              type="button"
                              onClick={() => void togglePreferScanlator(group.name)}
                              title={group.isPreferred ? 'Remove priority' : 'Prioritize group'}
                              className={`inline-flex min-h-[34px] items-center gap-1 rounded-xl px-2.5 text-[11px] font-medium transition-colors ${
                                group.isPreferred
                                  ? 'liquid-glass-accent text-white'
                                  : 'bg-white/[0.05] text-[#CBD5E1] hover:text-white'
                              }`}
                            >
                              <Star
                                className={`h-3 w-3 ${group.isPreferred ? 'fill-current' : ''}`}
                              />
                              <span>{group.isPreferred ? 'Preferred' : 'Prefer'}</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                if (
                                  selectedScanlator?.toLowerCase() === group.name.toLowerCase()
                                ) {
                                  setSelectedScanlator(null);
                                }
                                void toggleBlockScanlator(group.name);
                              }}
                              title={group.isBlocked ? 'Restore group' : 'Filter out group'}
                              className={`inline-flex min-h-[34px] items-center gap-1 rounded-xl px-2.5 text-[11px] font-medium transition-colors ${
                                group.isBlocked
                                  ? 'liquid-chip-active'
                                  : 'liquid-glass-subtle text-[#A1A1AA] hover:text-white'
                              }`}
                            >
                              <EyeOff className="h-3 w-3" />
                              <span>{group.isBlocked ? 'Hidden' : 'Hide'}</span>
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                </motion.div>
              )}
            </AnimatePresence>

            {/* Hidden scanlator chapters inline notice */}
            {hiddenByBlockCount > 0 && (
              <div className="flex items-center justify-between gap-2 text-xs text-[#A1A1AA]">
                <span>
                  {hiddenByBlockCount}{' '}
                  {hiddenByBlockCount === 1 ? 'chapter' : 'chapters'} filtered out by your scanlator settings
                </span>
                <button
                  type="button"
                  onClick={() => setShowBlockedHere(true)}
                  className="font-medium text-white hover:underline whitespace-nowrap"
                >
                  Show hidden
                </button>
              </div>
            )}

            {chapters.length > 12 && (
              <div className="relative max-w-xs">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#71717A]" />
                <input
                  type="text"
                  value={chapterQuery}
                  onChange={(e) => setChapterQuery(e.target.value)}
                  placeholder="Jump to chapter # or scanlator..."
                  className="min-h-[38px] w-full rounded-xl border border-white/10 bg-white/[0.04] pl-9 pr-8 text-xs text-[#F4F4F5] placeholder-[#71717A] focus:border-white/30 focus:outline-none"
                />
                {chapterQuery && (
                  <button
                    type="button"
                    aria-label="Clear chapter filter"
                    onClick={() => setChapterQuery('')}
                    className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-[#64748B] hover:text-white"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            )}
          </div>

          {/* Chapter List Rows */}
          {loadingChapters ? (
            <div className="space-y-2 py-4">
              {[0, 1, 2, 3].map((n) => (
                <div key={n} className="h-14 animate-pulse rounded-xl bg-white/[0.04]" />
              ))}
            </div>
          ) : chapterError ? (
            <div className="py-10 text-center">
              <p className="text-sm text-[#94A3B8]">{chapterError}</p>
            </div>
          ) : sortedChapters.length === 0 ? (
            <div className="py-10 text-center space-y-2">
              <p className="text-sm text-[#94A3B8]">
                {chapterQuery
                  ? `No chapters matching "${chapterQuery}".`
                  : selectedScanlator
                    ? `No chapters found for "${selectedScanlator}".`
                    : hiddenByBlockCount > 0
                      ? 'All chapters for this title are currently filtered out by your scanlator rules.'
                      : 'No English chapters available from this source yet.'}
              </p>
              {(selectedScanlator || hiddenByBlockCount > 0) && (
                <button
                  type="button"
                  onClick={() => {
                    setSelectedScanlator(null);
                    setShowBlockedHere(true);
                  }}
                  className="text-xs font-medium text-white hover:underline"
                >
                  Show all scanlators
                </button>
              )}
            </div>
          ) : (
            <div className="divide-y divide-white/[0.07]">
              {sortedChapters.map((ch) => {
                const isRead = readSet.has(ch.id);
                const isBookmarked = bookmarkedSet.has(ch.id);
                const isCurrent = libEntry?.lastChapterId === ch.id;
                const isFirstChapter = earliestChapter?.id === ch.id;
                const offlineMeta = offlineChapters[ch.id];
                const prog = downloadProgress[ch.id];

                return (
                  <div
                    key={ch.id}
                    ref={isFirstChapter ? firstChapterRowRef : undefined}
                    className="flex min-h-[60px] items-center justify-between gap-2 py-2.5"
                  >
                    <button
                      type="button"
                      onClick={() =>
                        onOpenReader(
                          series,
                          buildReaderSequence(ch),
                          ch.id,
                          isCurrent ? libEntry?.lastPage : 0,
                        )
                      }
                      className="liquid-hover-group flex min-w-0 flex-1 flex-col text-left py-1 group transition-transform duration-200 ease-out hover:translate-x-1"
                    >
                      <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                        {isBookmarked && (
                          <Bookmark className="h-3.5 w-3.5 shrink-0 fill-white text-white self-center" />
                        )}
                        <span
                          className={`liquid-hover-glow font-mono text-sm font-semibold tabular-nums shrink-0 ${
                            isCurrent
                              ? 'text-white'
                              : isRead
                                ? 'text-[#71717A]'
                                : 'text-[#E4E4E7] group-hover:text-white'
                          }`}
                        >
                          Ch. {ch.number}
                        </span>
                        {ch.title &&
                          !new RegExp(
                            `^(?:chapter|ch\\.?)\\s*${ch.number.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`,
                            'i',
                          ).test(ch.title.trim()) && (
                            <span
                              className={`text-xs sm:text-sm leading-snug ${
                                isRead ? 'text-[#71717A]' : 'text-[#D4D4D8]'
                              }`}
                            >
                              {ch.title}
                            </span>
                          )}
                      </div>
                      <p className="mt-0.5 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[11px] text-[#71717A] font-mono tabular-nums">
                        <span>
                          {(() => {
                            const dt = new Date(ch.publishedAt);
                            const sameYear = dt.getFullYear() === new Date().getFullYear();
                            return dt.toLocaleDateString(undefined, {
                              month: 'short',
                              day: 'numeric',
                              ...(sameYear ? {} : {year: 'numeric'}),
                            });
                          })()}
                        </span>
                        {ch.pageCount ? <span>· {ch.pageCount} pg</span> : null}
                        {offlineMeta ? <span className="text-[#A1A1AA]">· Offline</span> : null}
                        {isCurrent && libEntry?.totalPages ? (
                          <span className="text-[#D4D4D8]">
                            · Pg {libEntry.lastPage + 1}/{libEntry.totalPages}
                          </span>
                        ) : null}
                      </p>
                    </button>

                    <div className="flex items-center gap-0.5 shrink-0">
                      <button
                        type="button"
                        onClick={() =>
                          setBookmarkedChapterIds(toggleBookmarkedChapter(series.id, ch.id))
                        }
                        aria-label={isBookmarked ? `Remove bookmark on Ch. ${ch.number}` : `Bookmark Ch. ${ch.number}`}
                        title={isBookmarked ? 'Remove chapter bookmark' : 'Bookmark chapter'}
                        className={`flex min-h-[40px] min-w-[38px] items-center justify-center rounded-xl transition-colors ${
                          isBookmarked
                            ? 'text-white'
                            : 'text-[#71717A] hover:bg-white/8 hover:text-white'
                        }`}
                      >
                        <Bookmark className={`h-3.5 w-3.5 ${isBookmarked ? 'fill-current' : ''}`} />
                      </button>

                      <button
                        type="button"
                        onClick={() => handleToggleChapterRead(ch)}
                        aria-label={isRead ? `Mark Ch. ${ch.number} unread` : `Mark Ch. ${ch.number} read`}
                        title={isRead ? 'Mark as unread' : 'Mark as read (syncs duplicates)'}
                        className={`flex min-h-[40px] min-w-[38px] items-center justify-center rounded-xl transition-colors ${
                          isRead
                            ? 'text-[#A1A1AA] hover:bg-white/8 hover:text-white'
                            : 'text-[#71717A] hover:bg-white/8 hover:text-white'
                        }`}
                      >
                        {isRead ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                      </button>

                      {!isRead && (
                        <button
                          type="button"
                          onClick={() => handleMarkPreviousRead(ch)}
                          aria-label={`Mark Ch. ${ch.number} and all previous as read`}
                          title="Mark this & all previous chapters read"
                          className="hidden sm:flex min-h-[40px] min-w-[38px] items-center justify-center rounded-xl text-[#71717A] hover:bg-white/8 hover:text-white transition-colors"
                        >
                          <CheckCheck className="h-3.5 w-3.5" />
                        </button>
                      )}

                      {prog ? (
                        <span className="font-mono text-xs text-[#E4E4E7] tabular-nums px-2">
                          {prog.current}/{prog.total}
                        </span>
                      ) : offlineMeta ? (
                        <button
                          type="button"
                          onClick={() => void removeDownloadedChapter(ch.id)}
                          aria-label={`Remove offline chapter ${ch.number}`}
                          className="flex min-h-[40px] min-w-[40px] items-center justify-center rounded-xl text-[#E4E4E7] hover:bg-white/12 hover:text-white transition-colors"
                          title="Downloaded (tap to remove)"
                        >
                          <Check className="h-4 w-4" />
                          <Trash2 className="h-3.5 w-3.5 ml-0.5 opacity-70" />
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => void downloadChapter(series, ch)}
                          aria-label={`Download chapter ${ch.number} offline`}
                          className="flex min-h-[40px] min-w-[40px] items-center justify-center rounded-xl text-[#94A3B8] hover:bg-white/8 hover:text-white transition-colors"
                        >
                          <Download className="h-4 w-4" />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </motion.div>

      <NativeActionSheet
        open={copyMenuOpen}
        title={displayTitle}
        subtitle="Hold actions"
        onClose={() => setCopyMenuOpen(false)}
        actions={(() => {
          const list: NativeSheetAction[] = [
            {
              id: 'copy-title',
              label: 'Copy Title',
              sublabel: displayTitle,
              icon: <Copy className="h-4 w-4" />,
              onSelect: () => {
                void copyTextToClipboard(displayTitle).then((ok) =>
                  notify(ok ? 'Title copied.' : 'Could not copy title.', ok ? 'success' : 'error'),
                );
              },
            },
          ];
          if (secondaryTitle) {
            list.push({
              id: 'copy-alt-title',
              label: 'Copy Alt / Native Title',
              sublabel: secondaryTitle,
              icon: <Languages className="h-4 w-4" />,
              onSelect: () => {
                void copyTextToClipboard(secondaryTitle).then((ok) =>
                  notify(ok ? 'Alternative title copied.' : 'Could not copy title.', ok ? 'success' : 'error'),
                );
              },
            });
          }
          if (series.author && series.author !== 'Unknown') {
            list.push({
              id: 'copy-author',
              label: 'Copy Author',
              sublabel: series.author,
              icon: <FileText className="h-4 w-4" />,
              onSelect: () => {
                void copyTextToClipboard(series.author).then((ok) =>
                  notify(ok ? 'Author copied.' : 'Could not copy author.', ok ? 'success' : 'error'),
                );
              },
            });
          }
          if (series.synopsis) {
            list.push({
              id: 'copy-synopsis',
              label: 'Copy Synopsis',
              sublabel: series.synopsis.slice(0, 64),
              icon: <Copy className="h-4 w-4" />,
              onSelect: () => {
                void copyTextToClipboard(series.synopsis).then((ok) =>
                  notify(ok ? 'Synopsis copied.' : 'Could not copy synopsis.', ok ? 'success' : 'error'),
                );
              },
            });
          }
          list.push(
            {
              id: 'share-series',
              label: 'Share Series',
              sublabel: `${sourceName} · ${series.genres.slice(0, 2).join(', ') || 'Manga'}`,
              icon: <Share2 className="h-4 w-4" />,
              onSelect: () => {
                const sharePayload = secondaryTitle
                  ? `${displayTitle} (${secondaryTitle})`
                  : displayTitle;
                void shareSeriesText(displayTitle, sharePayload).then((res) => {
                  if (res === 'copied') notify('Series info copied to share.', 'success');
                });
              },
            },
            {
              id: 'view-hd-cover',
              label: 'View HD Cover',
              sublabel: 'Full-screen cover preview',
              icon: <ImageIcon className="h-4 w-4" />,
              onSelect: () => setHdCoverOpen(true),
            },
          );
          return list;
        })()}
      />

      {typeof document !== 'undefined' &&
        createPortal(
          <AnimatePresence>
            {hdCoverOpen && (
              <motion.div
                initial={{opacity: 0}}
                animate={{opacity: 1}}
                exit={{opacity: 0}}
                transition={{duration: 0.16}}
                onClick={(e) => {
                  e.stopPropagation();
                  setHdCoverOpen(false);
                }}
                role="dialog"
                aria-modal="true"
                aria-label={`${displayTitle} HD Cover`}
                className="fixed inset-0 z-[120] flex flex-col items-center justify-center bg-black/92 px-5 pt-16 pb-8"
              >
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setHdCoverOpen(false);
                  }}
                  aria-label="Close HD cover"
                  className="liquid-glass-subtle fixed top-[calc(max(env(safe-area-inset-top,0px),var(--mudai-safe-top,0px))+14px)] right-4 z-[130] flex h-11 w-11 items-center justify-center rounded-full text-white"
                >
                  <X className="h-5 w-5" />
                </button>
                <motion.div
                  initial={{opacity: 0, scale: 0.94}}
                  animate={{opacity: 1, scale: 1}}
                  exit={{opacity: 0, scale: 0.94}}
                  transition={{duration: 0.18, ease: EASE_FLOW}}
                  onClick={(e) => e.stopPropagation()}
                  className="max-h-[80dvh] max-w-[92vw] overflow-hidden rounded-2xl border border-white/15 shadow-[0_24px_60px_rgba(0,0,0,0.92)]"
                >
                  <img
                    src={series.coverUrl}
                    alt={displayTitle}
                    referrerPolicy="no-referrer"
                    draggable={false}
                    className="mudai-hd-image block max-h-[80dvh] max-w-[92vw] object-contain"
                  />
                </motion.div>
                <p className="mt-3 max-w-sm line-clamp-2 text-center text-xs font-medium text-[#A1A1AA]">
                  {displayTitle}
                </p>
              </motion.div>
            )}
          </AnimatePresence>,
          document.body,
        )}
    </motion.div>
  );
};
