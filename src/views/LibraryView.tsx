import React, {useEffect, useMemo, useRef, useState} from 'react';
import {AnimatePresence, motion} from 'motion/react';
import {
  ArrowUpDown,
  BookOpen,
  Check,
  CheckSquare,
  Compass,
  HardDrive,
  Heart,
  HelpCircle,
  Layers,
  Play,
  Search,
  Shuffle,
  Trash2,
  X,
} from 'lucide-react';
import {CoverImage} from '../components/CoverImage';
import {useApp} from '../context/AppContext';
import {triggerFeedback} from '../services/feedbackService';
import {matchesLibraryPowerQuery} from '../services/readerEnhancements';
import {getDisplayTitle} from '../services/sourceRegistry';
import type {LibraryItem, Series, ShelfType} from '../types/reader';

interface LibraryViewProps {
  onSelectSeries: (series: Series) => void;
  onQuickResume: (item: LibraryItem) => void;
  onNavigateDiscover: () => void;
  onNavigateSources?: () => void;
  onNavigateDownloads?: () => void;
}

type LibraryFilter = 'all' | 'favorites' | 'downloaded' | ShelfType;
type SortKey = 'recent' | 'title' | 'unread' | 'random';

const LONG_PRESS_MS = 420;
const MOVE_CANCEL_PX = 10;

const SHELF_OPTIONS: Array<{id: ShelfType; label: string}> = [
  {id: 'reading', label: 'Reading'},
  {id: 'plan_to_read', label: 'Plan to Read'},
  {id: 'completed', label: 'Completed'},
  {id: 'on_hold', label: 'On Hold'},
];

function libraryItemToSeries(item: LibraryItem): Series {
  return {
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
    synopsis: 'Saved in your personal library.',
    chapterCount: item.totalChapters,
    updatedAt: new Date(item.updatedAt).toISOString(),
  };
}

export const LibraryView: React.FC<LibraryViewProps> = ({
  onSelectSeries,
  onQuickResume,
  onNavigateDiscover,
  onNavigateSources,
  onNavigateDownloads,
}) => {
  const {
    library,
    extensions,
    offlineChapters,
    settings,
    setSeriesShelf,
    toggleFavorite,
    removeFromLibrary,
    notify,
  } = useApp();
  const [activeFilter, setActiveFilter] = useState<LibraryFilter>('all');
  const [sortBy, setSortBy] = useState<SortKey>('recent');
  const [randomSeed, setRandomSeed] = useState(() => Date.now());
  const [searchQuery, setSearchQuery] = useState('');
  const [showQueryHelp, setShowQueryHelp] = useState(false);
  const [selectMode, setSelectMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [actionItemId, setActionItemId] = useState<string | null>(null);
  const [holdingId, setHoldingId] = useState<string | null>(null);

  const pressTimerRef = useRef<number | null>(null);
  const pressOriginRef = useRef<{x: number; y: number} | null>(null);
  const longPressFiredRef = useRef(false);

  const clearPressTimer = () => {
    if (pressTimerRef.current !== null) {
      window.clearTimeout(pressTimerRef.current);
      pressTimerRef.current = null;
    }
    pressOriginRef.current = null;
    setHoldingId(null);
  };

  useEffect(() => {
    return () => {
      if (pressTimerRef.current !== null) {
        window.clearTimeout(pressTimerRef.current);
      }
    };
  }, []);

  const allItems = useMemo(() => Object.values(library), [library]);
  const actionItem = actionItemId ? library[actionItemId] ?? null : null;

  const sourceNameMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const ext of extensions) map.set(ext.id, ext.name);
    return map;
  }, [extensions]);

  const downloadedSeriesIds = useMemo(() => {
    const set = new Set<string>();
    Object.values(offlineChapters).forEach((meta) => set.add(meta.seriesId));
    return set;
  }, [offlineChapters]);

  const continueItem = useMemo(() => {
    const withProgress = allItems
      .filter((item) => item.lastChapterId || item.shelf === 'reading')
      .sort((a, b) => b.updatedAt - a.updatedAt);
    return withProgress[0] ?? null;
  }, [allItems]);

  const filteredItems = useMemo(() => {
    const list = allItems.filter((item) => {
      if (activeFilter === 'favorites' && !item.isFavorite) return false;
      if (activeFilter === 'downloaded' && !downloadedSeriesIds.has(item.seriesId)) return false;
      if (
        activeFilter !== 'all' &&
        activeFilter !== 'favorites' &&
        activeFilter !== 'downloaded' &&
        item.shelf !== activeFilter
      ) {
        return false;
      }
      if (searchQuery.trim()) {
        const displayTitle = getDisplayTitle(item, settings.preferEnglishTitles);
        const srcName = sourceNameMap.get(item.sourceId) || item.sourceId;
        if (!matchesLibraryPowerQuery(item, searchQuery, displayTitle, srcName)) {
          return false;
        }
      }
      return true;
    });

    if (sortBy === 'random') {
      const hash = (id: string) => {
        let h = randomSeed % 100000;
        for (let i = 0; i < id.length; i++) {
          h = (h * 31 + id.charCodeAt(i)) % 2147483647;
        }
        return h;
      };
      list.sort((a, b) => hash(a.seriesId) - hash(b.seriesId));
    } else {
      list.sort((a, b) => {
        if (sortBy === 'title') {
          return getDisplayTitle(a, settings.preferEnglishTitles).localeCompare(
            getDisplayTitle(b, settings.preferEnglishTitles),
          );
        }
        if (sortBy === 'unread') {
          const unreadA = Math.max(0, a.totalChapters - a.readChapterIds.length);
          const unreadB = Math.max(0, b.totalChapters - b.readChapterIds.length);
          return unreadB - unreadA;
        }
        return b.updatedAt - a.updatedAt;
      });
    }
    return list;
  }, [
    allItems,
    activeFilter,
    downloadedSeriesIds,
    searchQuery,
    sortBy,
    randomSeed,
    settings.preferEnglishTitles,
    sourceNameMap,
  ]);

  const handlePickRandom = () => {
    const pool = filteredItems.length > 0 ? filteredItems : allItems;
    if (pool.length === 0) {
      notify('Add titles to your library first.');
      return;
    }
    const pick = pool[Math.floor(Math.random() * pool.length)];
    onSelectSeries(libraryItemToSeries(pick));
  };

  const toggleSelectItem = (seriesId: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(seriesId)) next.delete(seriesId);
      else next.add(seriesId);
      return next;
    });
  };

  const handleBulkMoveShelf = async (shelf: ShelfType) => {
    const ids = Array.from(selectedIds);
    for (const id of ids) {
      const item = library[id];
      if (item) await setSeriesShelf(libraryItemToSeries(item), shelf);
    }
    setSelectedIds(new Set());
    setSelectMode(false);
  };

  const handleBulkRemove = async () => {
    const ids = Array.from(selectedIds);
    for (const id of ids) {
      await removeFromLibrary(id);
    }
    setSelectedIds(new Set());
    setSelectMode(false);
  };

  const openQuickActionSheet = (item: LibraryItem) => {
    triggerFeedback('nav');
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      try {
        navigator.vibrate(18);
      } catch {
        // Ignore unsupported vibration
      }
    }
    setActionItemId(item.seriesId);
  };

  const handleCardPointerDown = (item: LibraryItem, e: React.PointerEvent<HTMLButtonElement>) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    longPressFiredRef.current = false;
    clearPressTimer();
    pressOriginRef.current = {x: e.clientX, y: e.clientY};
    setHoldingId(item.seriesId);
    pressTimerRef.current = window.setTimeout(() => {
      pressTimerRef.current = null;
      pressOriginRef.current = null;
      setHoldingId(null);
      longPressFiredRef.current = true;
      openQuickActionSheet(item);
    }, LONG_PRESS_MS);
  };

  const handleCardPointerMove = (e: React.PointerEvent<HTMLButtonElement>) => {
    const origin = pressOriginRef.current;
    if (!origin) return;
    if (Math.hypot(e.clientX - origin.x, e.clientY - origin.y) > MOVE_CANCEL_PX) {
      clearPressTimer();
    }
  };

  const filterTabs: Array<{id: LibraryFilter; label: string; count: number}> = [
    {id: 'all', label: 'All', count: allItems.length},
    {id: 'reading', label: 'Reading', count: allItems.filter((i) => i.shelf === 'reading').length},
    {id: 'favorites', label: 'Favorites', count: allItems.filter((i) => i.isFavorite).length},
    {
      id: 'downloaded',
      label: 'Downloaded',
      count: allItems.filter((i) => downloadedSeriesIds.has(i.seriesId)).length,
    },
    {
      id: 'plan_to_read',
      label: 'Plan to Read',
      count: allItems.filter((i) => i.shelf === 'plan_to_read').length,
    },
    {
      id: 'completed',
      label: 'Completed',
      count: allItems.filter((i) => i.shelf === 'completed').length,
    },
  ];

  return (
    <div className="space-y-6">
      {/* Dominant Focal Anchor: Continue Reading (rich cover-lit Apple-fluid showcase card) */}
      {continueItem && (
        <section aria-label="Continue reading">
          <div className="liquid-glass relative overflow-hidden rounded-[28px] p-4 sm:p-5">
            {/* Soft ambient tint from the active cover so the library feels warm & alive */}
            {continueItem.coverUrl && (
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 opacity-25"
                style={{
                  backgroundImage: `radial-gradient(circle at 18% 45%, rgba(129, 140, 248, 0.34), transparent 58%), radial-gradient(circle at 86% 20%, rgba(251, 191, 36, 0.22), transparent 52%)`,
                }}
              />
            )}
            <div className="relative z-10 flex items-start gap-3.5 sm:gap-4">
              <button
                type="button"
                onClick={() => onSelectSeries(libraryItemToSeries(continueItem))}
                className="relative block w-[92px] sm:w-[116px] shrink-0 overflow-hidden rounded-[20px] text-left group shadow-[0_16px_32px_-8px_rgba(0,0,0,0.85)]"
              >
                <CoverImage
                  src={continueItem.coverUrl}
                  alt={getDisplayTitle(continueItem, settings.preferEnglishTitles)}
                  priority
                  className="aspect-[3/4] w-full rounded-[20px] border border-white/15"
                />
              </button>

              <div className="flex flex-1 flex-col min-w-0">
                <p className="text-xs font-medium text-indigo-200/80 truncate">
                  Continue reading · {continueItem.format === 'manhwa' ? 'Long Strip' : 'Manga'}
                </p>
                <h2 className="mt-1 line-clamp-2 text-[18px] sm:text-[21px] font-bold leading-snug tracking-tight text-white break-words">
                  {getDisplayTitle(continueItem, settings.preferEnglishTitles)}
                </h2>
                <p className="mt-0.5 truncate text-[13px] text-[#B4BCD0]">
                  {continueItem.author}
                  {continueItem.genres.length ? ` · ${continueItem.genres.slice(0, 2).join(', ')}` : ''}
                </p>

                {/* Progress Bar & Numeric Readout */}
                <div className="mt-3">
                  <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-0.5 text-[11.5px] sm:text-xs text-[#B4BCD0] mb-1.5">
                    <span className="font-mono tabular-nums whitespace-nowrap">
                      {continueItem.lastChapterNumber
                        ? `Ch. ${continueItem.lastChapterNumber}`
                        : 'Not started'}
                      {continueItem.totalPages > 0
                        ? ` · Pg ${continueItem.lastPage + 1}/${continueItem.totalPages}`
                        : ''}
                    </span>
                    <span className="font-mono tabular-nums whitespace-nowrap text-[#9CA3AF]">
                      {continueItem.readChapterIds.length}/
                      {Math.max(continueItem.totalChapters, continueItem.readChapterIds.length)} ch
                    </span>
                  </div>
                  <div className="h-2 w-full overflow-hidden rounded-full bg-white/12">
                    <div
                      className="liquid-prism-fill h-full rounded-full transition-all duration-300"
                      style={{
                        width: `${Math.min(
                          100,
                          continueItem.totalPages > 0
                            ? Math.round(((continueItem.lastPage + 1) / continueItem.totalPages) * 100)
                            : continueItem.totalChapters > 0
                              ? Math.round(
                                  (continueItem.readChapterIds.length / continueItem.totalChapters) * 100,
                                )
                              : 12,
                        )}%`,
                      }}
                    />
                  </div>
                </div>
              </div>
            </div>

            <div className="relative z-10 mt-4 flex items-center gap-2.5">
              <motion.button
                type="button"
                whileTap={{scale: 0.97}}
                onClick={() => onQuickResume(continueItem)}
                className="liquid-glass-accent inline-flex min-h-[48px] flex-1 min-w-0 items-center justify-center gap-2 rounded-2xl px-5 text-sm font-semibold text-white whitespace-nowrap"
              >
                <Play className="h-4 w-4 shrink-0 fill-current" />
                <span className="truncate">
                  {continueItem.lastChapterNumber
                    ? `Resume Ch. ${continueItem.lastChapterNumber}`
                    : 'Start Reading'}
                </span>
              </motion.button>
              <button
                type="button"
                onClick={() => onSelectSeries(libraryItemToSeries(continueItem))}
                className="liquid-glass-subtle inline-flex min-h-[48px] shrink-0 items-center justify-center rounded-2xl px-5 text-sm font-medium text-[#F5F7FA] hover:text-white transition-colors whitespace-nowrap"
              >
                <span>Info</span>
              </button>
            </div>
          </div>
        </section>
      )}

      {/* Shelf Filters + Local Filter Search & Sort */}
      <section aria-label="Library shelves" className="space-y-4">
        <div className="flex flex-col gap-3.5 lg:flex-row lg:items-center lg:justify-between">
          <div className="liquid-segment-track inline-flex items-center gap-1 rounded-full p-1 overflow-x-auto no-scrollbar max-w-full">
            {filterTabs.map((tab) => {
              const active = activeFilter === tab.id;
              return (
                <motion.button
                  key={tab.id}
                  type="button"
                  whileTap={{scale: 0.96}}
                  onClick={() => setActiveFilter(tab.id)}
                  className={`relative inline-flex min-h-[44px] items-center justify-center rounded-full px-4 text-[13.5px] font-medium transition-colors whitespace-nowrap shrink-0 ${
                    active ? 'text-white font-semibold' : 'text-[#A1A1AA] hover:text-[#F4F4F5]'
                  }`}
                >
                  {active && (
                    <motion.span
                      layoutId="library-shelf-glow"
                      transition={{type: 'spring', stiffness: 460, damping: 34, mass: 0.72}}
                      className="liquid-segment-thumb inset-0 rounded-full"
                    />
                  )}
                  <span
                    className={`relative z-10 inline-flex items-center ${
                      active ? 'liquid-segment-label-active' : ''
                    }`}
                  >
                    <span className="liquid-btn-glow">{tab.label}</span>
                    <span
                      className={`ml-1.5 font-mono text-xs tabular-nums ${
                        active ? 'text-white/85' : 'text-[#71717A]'
                      }`}
                    >
                      {tab.count}
                    </span>
                  </span>
                </motion.button>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <div className="liquid-search-bar liquid-hover-group flex flex-1 items-center gap-2.5 rounded-2xl px-4 min-w-[200px] lg:w-64">
              <Search className="liquid-search-icon h-[18px] w-[18px] shrink-0 text-[#9CA3AF]" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Filter library..."
                aria-label="Filter library with power search operators"
                className="min-h-[50px] w-full bg-transparent text-[15px] text-[#F4F4F5] placeholder-[#8A8A96] focus:outline-none min-w-0"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  aria-label="Clear filter"
                  className="p-1 text-[#A1A1AA] hover:text-white"
                >
                  <X className="h-4 w-4" />
                </button>
              )}
              <button
                type="button"
                onClick={() => setShowQueryHelp((v) => !v)}
                aria-label="Search syntax help"
                title="Power search operators"
                className={`p-1.5 transition-colors ${
                  showQueryHelp ? 'text-white' : 'text-[#8A8A96] hover:text-white'
                }`}
              >
                <HelpCircle className="h-4 w-4" />
              </button>
            </div>

            <motion.button
              type="button"
              whileTap={{scale: 0.96}}
              onClick={() => {
                if (sortBy === 'unread') setRandomSeed(Date.now());
                setSortBy((prev) =>
                  prev === 'recent'
                    ? 'title'
                    : prev === 'title'
                      ? 'unread'
                      : prev === 'unread'
                        ? 'random'
                        : 'recent',
                );
              }}
              className="liquid-search-bar liquid-hover-group inline-flex min-h-[50px] items-center gap-2 rounded-2xl px-4 text-[13.5px] font-medium text-[#E2E8F0] hover:text-white whitespace-nowrap shrink-0"
            >
              <ArrowUpDown className="liquid-search-icon h-4 w-4 text-[#A5B4FC]" />
              <span className="liquid-hover-glow">
                {sortBy === 'recent'
                  ? 'Recent'
                  : sortBy === 'title'
                    ? 'A–Z'
                    : sortBy === 'unread'
                      ? 'Unread'
                      : 'Shuffle'}
              </span>
            </motion.button>

            {allItems.length > 1 && (
              <>
                <button
                  type="button"
                  onClick={handlePickRandom}
                  title="Pick a random title from your library"
                  aria-label="Pick a random title"
                  className="liquid-search-bar liquid-hover-group inline-flex min-h-[50px] min-w-[50px] items-center justify-center rounded-2xl px-3.5 text-sm font-medium text-[#E2E8F0] hover:text-white shrink-0"
                >
                  <Shuffle className="liquid-search-icon h-[18px] w-[18px]" />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setSelectMode((v) => !v);
                    setSelectedIds(new Set());
                  }}
                  title="Bulk select titles"
                  aria-label="Toggle multi-select mode"
                  className={`liquid-search-bar liquid-hover-group inline-flex min-h-[50px] min-w-[50px] items-center justify-center rounded-2xl px-3.5 text-sm font-medium transition-colors shrink-0 ${
                    selectMode ? 'text-white ring-1 ring-white/35' : 'text-[#E2E8F0] hover:text-white'
                  }`}
                >
                  <CheckSquare className="liquid-search-icon h-[18px] w-[18px]" />
                </button>
              </>
            )}
          </div>
        </div>

        {/* Quiet Power Search Operator Guide */}
        {showQueryHelp && (
          <div className="liquid-glass-subtle rounded-2xl px-4 py-3.5 text-xs text-[#B4BCD0] flex flex-wrap items-center gap-x-4 gap-y-2">
            <span className="font-semibold text-[#F4F4F5]">Power Search:</span>
            <span className="font-mono text-xs">genre:action</span>
            <span className="font-mono text-xs">author:oda</span>
            <span className="font-mono text-xs">src:manhwa</span>
            <span className="font-mono text-xs">unread&gt;0</span>
            <span className="font-mono text-xs">fav:yes</span>
            <span className="font-mono text-xs">-romance</span>
            <span className="font-mono text-xs">solo OR tower</span>
          </div>
        )}

        {/* Bulk Multi-Select Toolbar */}
        {selectMode && (
          <div className="liquid-glass rounded-2xl px-4 py-3.5 flex flex-wrap items-center justify-between gap-2.5">
            <p className="font-mono text-sm font-semibold text-[#F4F4F5] tabular-nums">
              {selectedIds.size} selected
            </p>
            <div className="flex flex-wrap items-center gap-2">
              {SHELF_OPTIONS.map((shelfOpt) => (
                <button
                  key={shelfOpt.id}
                  type="button"
                  disabled={selectedIds.size === 0}
                  onClick={() => void handleBulkMoveShelf(shelfOpt.id)}
                  className="liquid-glass-subtle min-h-[42px] rounded-xl px-3.5 text-xs font-medium text-[#E4E4E7] hover:text-white disabled:opacity-40"
                >
                  {shelfOpt.label === 'Plan to Read' ? 'Plan' : shelfOpt.label}
                </button>
              ))}
              <button
                type="button"
                disabled={selectedIds.size === 0}
                onClick={() => void handleBulkRemove()}
                className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl bg-rose-500/20 border border-rose-400/35 px-3.5 text-xs font-semibold text-rose-200 hover:bg-rose-500/30 disabled:opacity-40"
              >
                <Trash2 className="h-4 w-4" />
                <span>Remove</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setSelectMode(false);
                  setSelectedIds(new Set());
                }}
                className="min-h-[42px] px-3 text-xs font-medium text-[#A1A1AA] hover:text-white"
              >
                Done
              </button>
            </div>
          </div>
        )}

        {/* Cover Grid */}
        {filteredItems.length === 0 ? (
          <div className="liquid-glass rounded-[28px] px-6 py-16 text-center">
            <BookOpen className="mx-auto mb-3.5 h-10 w-10 text-indigo-300/65" strokeWidth={1.5} />
            <p className="text-lg font-semibold text-[#F5F7FA]">
              {allItems.length === 0 ? 'Your library is empty' : 'No titles in this shelf'}
            </p>
            <p className="mx-auto mt-2 max-w-md text-sm text-[#B4BCD0] leading-relaxed">
              {activeFilter === 'downloaded'
                ? 'Download any chapter from a series page to read offline here.'
                : extensions.length === 0
                  ? 'Add an extension repository in Sources, install extensions, then add titles to your library.'
                  : 'Browse your installed sources in Discover to add titles and track your reading progress.'}
            </p>
            <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
              {extensions.length === 0 && onNavigateSources ? (
                <motion.button
                  type="button"
                  whileTap={{scale: 0.97}}
                  onClick={onNavigateSources}
                  className="liquid-glass-accent inline-flex min-h-[50px] items-center gap-2 rounded-2xl px-6 text-sm font-semibold text-white"
                >
                  <Layers className="h-4 w-4" />
                  <span>Open Sources</span>
                </motion.button>
              ) : (
                <motion.button
                  type="button"
                  whileTap={{scale: 0.97}}
                  onClick={onNavigateDiscover}
                  className="liquid-glass-accent inline-flex min-h-[50px] items-center gap-2 rounded-2xl px-6 text-sm font-semibold text-white"
                >
                  <Compass className="h-4 w-4" />
                  <span>Open Discover</span>
                </motion.button>
              )}
              {onNavigateDownloads && Object.keys(offlineChapters).length > 0 && (
                <button
                  type="button"
                  onClick={onNavigateDownloads}
                  className="liquid-glass-subtle inline-flex min-h-[50px] items-center gap-2 rounded-2xl px-5 text-sm font-medium text-[#F5F7FA] hover:text-white transition-colors"
                >
                  <HardDrive className="h-4 w-4 text-[#D4D4D8]" />
                  <span>Offline Downloads</span>
                </button>
              )}
            </div>
          </div>
        ) : (
          <>
            <div className="grid grid-cols-2 gap-x-3.5 gap-y-5 sm:grid-cols-3 sm:gap-x-4 sm:gap-y-6 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6">
              {filteredItems.map((item) => {
                const unread = Math.max(0, item.totalChapters - item.readChapterIds.length);
                const isOffline = downloadedSeriesIds.has(item.seriesId);
                const isHolding = holdingId === item.seriesId;
                const progressPct =
                  item.totalChapters > 0
                    ? Math.min(100, Math.round((item.readChapterIds.length / item.totalChapters) * 100))
                    : 0;

                const cardInner = (
                  <>
                    <div
                      className={`relative aspect-[3/4] w-full shrink-0 overflow-hidden rounded-[22px] border bg-white/[0.04] shadow-[0_16px_34px_-12px_rgba(0,0,0,0.88)] transition-colors ${
                        isHolding
                          ? 'border-indigo-300/60 ring-2 ring-indigo-300/35'
                          : 'border-white/14 group-hover:border-white/28'
                      }`}
                    >
                      <CoverImage
                        src={item.coverUrl}
                        alt={getDisplayTitle(item, settings.preferEnglishTitles)}
                        className="h-full w-full pointer-events-none select-none"
                      />
                      <span aria-hidden="true" className="liquid-cover-sheen" />
                      <div className="pointer-events-none absolute inset-x-0 bottom-0 h-24 bg-gradient-to-t from-black/92 via-black/48 to-transparent" />

                      {/* Unread numeric counter or Bulk Select check */}
                      {selectMode ? (
                        <span
                          className={`absolute top-2.5 left-2.5 flex h-7 w-7 items-center justify-center rounded-xl border transition-colors ${
                            selectedIds.has(item.seriesId)
                              ? 'border-white bg-white text-black'
                              : 'border-white/35 bg-black/80 text-transparent'
                          }`}
                        >
                          <Check className="h-4 w-4" strokeWidth={2.5} />
                        </span>
                      ) : (
                        unread > 0 && (
                          <span className="absolute top-2.5 left-2.5 inline-flex max-w-[calc(100%-5.25rem)] items-center justify-center truncate rounded-lg bg-black/82 border border-white/15 px-2.5 py-1 font-mono text-xs font-semibold leading-none text-white tabular-nums shadow-md">
                            {unread} left
                          </span>
                        )
                      )}

                      {/* Subtle icon indicators for Favorite / Offline */}
                      <div className="absolute top-2.5 right-2.5 flex items-center gap-1.5">
                        {isOffline && (
                          <span
                            title="Downloaded offline"
                            className="flex h-7 w-7 items-center justify-center rounded-lg bg-black/82 border border-white/15 text-indigo-200"
                          >
                            <HardDrive className="h-3.5 w-3.5" />
                          </span>
                        )}
                        {item.isFavorite && (
                          <span
                            title="Favorite"
                            className="flex h-7 w-7 items-center justify-center rounded-lg bg-black/82 border border-rose-400/30 text-rose-400"
                          >
                            <Heart className="h-3.5 w-3.5 fill-current" />
                          </span>
                        )}
                      </div>

                      {/* Progress bar at bottom edge of cover */}
                      <div className="absolute inset-x-3 bottom-3">
                        <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/18">
                          <div
                            className="liquid-prism-fill h-full rounded-full"
                            style={{width: `${progressPct}%`}}
                          />
                        </div>
                      </div>
                    </div>

                    <div className="mt-2.5 w-full min-w-0 space-y-1 px-0.5">
                      <h3 className="block w-full line-clamp-2 text-[15px] font-semibold leading-[1.32] text-[#F5F7FA] break-words">
                        {getDisplayTitle(item, settings.preferEnglishTitles)}
                      </h3>
                      <p className="block w-full truncate text-[13px] leading-normal text-[#A8B0C2]">
                        {item.author}
                        {item.lastChapterNumber ? ` · Ch. ${item.lastChapterNumber}` : ''}
                      </p>
                    </div>
                  </>
                );

                const cardClassName = `liquid-hover-group group flex w-full min-w-0 flex-col items-stretch text-left select-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/40 rounded-[22px] ${
                  selectMode && selectedIds.has(item.seriesId)
                    ? 'ring-2 ring-white/75 p-1 -m-1'
                    : ''
                }`;

                const handleCardClick = () => {
                  if (longPressFiredRef.current) {
                    longPressFiredRef.current = false;
                    return;
                  }
                  if (selectMode) toggleSelectItem(item.seriesId);
                  else onSelectSeries(libraryItemToSeries(item));
                };

                return (
                  <button
                    key={item.seriesId}
                    type="button"
                    onClick={handleCardClick}
                    onPointerDown={(e) => handleCardPointerDown(item, e)}
                    onPointerMove={handleCardPointerMove}
                    onPointerUp={clearPressTimer}
                    onPointerCancel={clearPressTimer}
                    onPointerLeave={clearPressTimer}
                    onContextMenu={(e) => {
                      e.preventDefault();
                      clearPressTimer();
                      openQuickActionSheet(item);
                    }}
                    className={cardClassName}
                  >
                    {cardInner}
                  </button>
                );
              })}
            </div>

            <p className="pt-1 text-center text-xs text-[#8A92A6]">
              Press &amp; hold any cover to favorite, change shelf, or remove from your library
            </p>
          </>
        )}
      </section>

      {/* Native-Style Long-Press Quick Action Bottom Sheet */}
      <AnimatePresence>
        {actionItem && (
          <motion.div
            initial={{opacity: 0}}
            animate={{opacity: 1}}
            exit={{opacity: 0}}
            transition={{duration: 0.16}}
            onClick={() => setActionItemId(null)}
            className="fixed inset-0 z-50 flex items-end justify-center bg-black/78 p-3 pb-safe"
            role="dialog"
            aria-modal="true"
            aria-label="Library item actions"
          >
            <motion.div
              initial={{y: 44, opacity: 0, scale: 0.98}}
              animate={{y: 0, opacity: 1, scale: 1}}
              exit={{y: 36, opacity: 0, scale: 0.98}}
              transition={{type: 'spring', stiffness: 420, damping: 34, mass: 0.8}}
              onClick={(e) => e.stopPropagation()}
              className="liquid-glass-modal w-full max-w-md rounded-[30px] p-5 space-y-4"
            >
              {/* Drag handle */}
              <div className="mx-auto h-1.5 w-11 rounded-full bg-white/20" />

              {/* Series header preview */}
              <div className="flex items-center gap-3.5">
                <div className="h-16 w-12 shrink-0 overflow-hidden rounded-xl border border-white/15">
                  <CoverImage
                    src={actionItem.coverUrl}
                    alt={getDisplayTitle(actionItem, settings.preferEnglishTitles)}
                    className="h-full w-full"
                  />
                </div>
                <div className="min-w-0 flex-1">
                  <h3 className="truncate text-base font-bold text-white">
                    {getDisplayTitle(actionItem, settings.preferEnglishTitles)}
                  </h3>
                  <p className="mt-0.5 truncate text-xs text-[#A8B0C2]">
                    {actionItem.author}
                    {actionItem.lastChapterNumber ? ` · Ch. ${actionItem.lastChapterNumber}` : ''}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setActionItemId(null)}
                  aria-label="Close modal"
                  className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-white/[0.08] text-[#D4D4D8] hover:text-white"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>

              {/* Primary Read CTA */}
              <button
                type="button"
                onClick={() => {
                  const target = actionItem;
                  setActionItemId(null);
                  onQuickResume(target);
                }}
                className="liquid-glass-accent flex min-h-[52px] w-full min-w-0 items-center justify-center gap-2 rounded-2xl px-5 text-sm font-semibold text-white"
              >
                <Play className="h-4 w-4 shrink-0 fill-current" />
                <span className="truncate">
                  {actionItem.lastChapterNumber
                    ? `Resume Ch. ${actionItem.lastChapterNumber}`
                    : 'Start Reading'}
                </span>
              </button>

              {/* Favorite + Multi-Select Row */}
              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => {
                    void toggleFavorite(libraryItemToSeries(actionItem));
                  }}
                  className={`flex min-h-[50px] items-center justify-center gap-2 rounded-2xl border px-3.5 text-sm font-semibold transition-colors ${
                    actionItem.isFavorite
                      ? 'border-rose-400/40 bg-rose-500/18 text-rose-200'
                      : 'liquid-glass-subtle text-[#F4F4F5] hover:bg-white/[0.08]'
                  }`}
                >
                  <Heart
                    className={`h-4 w-4 ${actionItem.isFavorite ? 'fill-current text-rose-400' : ''}`}
                  />
                  <span>{actionItem.isFavorite ? 'Favorited' : 'Favorite'}</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    const id = actionItem.seriesId;
                    setActionItemId(null);
                    setSelectMode(true);
                    setSelectedIds(new Set([id]));
                  }}
                  className="liquid-glass-subtle flex min-h-[50px] items-center justify-center gap-2 rounded-2xl px-3.5 text-sm font-semibold text-[#F4F4F5] hover:bg-white/[0.08]"
                >
                  <CheckSquare className="h-4 w-4" />
                  <span>Select Multiple</span>
                </button>
              </div>

              {/* Move Shelf Picker */}
              <div className="space-y-2">
                <p className="text-xs font-medium text-[#A8B0C2] px-0.5">Move to shelf</p>
                <div className="grid grid-cols-2 gap-2">
                  {SHELF_OPTIONS.map((shelfOpt) => {
                    const isCurrent = actionItem.shelf === shelfOpt.id;
                    return (
                      <button
                        key={shelfOpt.id}
                        type="button"
                        onClick={() => {
                          void setSeriesShelf(libraryItemToSeries(actionItem), shelfOpt.id);
                          setActionItemId(null);
                        }}
                        className={`flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border px-3 text-xs font-semibold transition-colors ${
                          isCurrent
                            ? 'border-white/40 bg-white/16 text-white'
                            : 'border-white/10 bg-white/[0.04] text-[#CBD5E1] hover:bg-white/[0.08] hover:text-white'
                        }`}
                      >
                        {isCurrent && <Check className="h-3.5 w-3.5" />}
                        <span>{shelfOpt.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Destructive Remove from Library CTA */}
              <button
                type="button"
                onClick={() => {
                  const id = actionItem.seriesId;
                  setActionItemId(null);
                  void removeFromLibrary(id);
                }}
                className="flex min-h-[52px] w-full items-center justify-center gap-2 rounded-2xl border border-rose-400/35 bg-rose-500/18 px-4 text-sm font-semibold text-rose-200 hover:bg-rose-500/28 active:scale-[0.98] transition-all"
              >
                <Trash2 className="h-4 w-4" />
                <span>Remove from Library</span>
              </button>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};
