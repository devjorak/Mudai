import React, {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {AnimatePresence, motion} from 'motion/react';
import {
  BookmarkCheck,
  BookmarkPlus,
  BookOpen,
  ChevronUp,
  HardDrive,
  Languages,
  Layers,
  RefreshCw,
  Search,
  SlidersHorizontal,
  User as UserIcon,
  X,
} from 'lucide-react';
import {CoverImage} from '../components/CoverImage';
import {useApp} from '../context/AppContext';
import {triggerFeedback} from '../services/feedbackService';
import {
  ALL_GENRES,
  getDisplayTitle,
  getSourceRelayUrl,
  isStaticGitHubHost,
  resolveAdapter,
  setSourceRelayUrl,
  testSourceRelayUrl,
} from '../services/sourceRegistry';
import type {Series, SeriesFormat} from '../types/reader';

interface DiscoverViewProps {
  onSelectSeries: (series: Series) => void;
  onOpenDownloads?: () => void;
  onOpenSources?: () => void;
  initialSourceId?: string;
}

const EASE_FLOW = [0.22, 1, 0.36, 1] as const;
const SPRING_PANEL = {type: 'spring' as const, stiffness: 390, damping: 32, mass: 0.82};
const SPRING_GLOW = {type: 'spring' as const, stiffness: 420, damping: 32, mass: 0.78};

export const DiscoverView: React.FC<DiscoverViewProps> = ({
  onSelectSeries,
  onOpenDownloads,
  onOpenSources,
  initialSourceId,
}) => {
  const {extensions, library, settings, updateSettings, addOrUpdateLibrary} = useApp();

  const enabledExtensions = useMemo(() => {
    const enabled = extensions.filter((e) => e.enabled);
    const isLocalExt = (ext: (typeof enabled)[number]) =>
      ext.type === 'local' || ext.id === 'local_pack';
    return [...enabled].sort((a, b) => {
      const aLocal = isLocalExt(a) ? 0 : 1;
      const bLocal = isLocalExt(b) ? 0 : 1;
      if (aLocal !== bLocal) return aLocal - bLocal;
      return a.name.localeCompare(b.name);
    });
  }, [extensions]);

  const [sourceId, setSourceId] = useState<string>(initialSourceId || 'all');

  useEffect(() => {
    if (initialSourceId) {
      setSourceId(initialSourceId);
    }
  }, [initialSourceId]);

  const [query, setQuery] = useState('');
  const [author, setAuthor] = useState('');
  const [format, setFormat] = useState<'all' | SeriesFormat>('all');
  const [selectedGenres, setSelectedGenres] = useState<string[]>([]);
  const [searchExpanded, setSearchExpanded] = useState(false);

  const searchContainerRef = useRef<HTMLDivElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const searchMountedRef = useRef(false);

  useEffect(() => {
    if (!searchMountedRef.current) {
      searchMountedRef.current = true;
      return;
    }
    triggerFeedback('pop');
  }, [searchExpanded]);

  const [results, setResults] = useState<Series[]>([]);
  const [page, setPage] = useState(1);
  const [hasMore, setHasMore] = useState(true);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [relayInput, setRelayInput] = useState(() => getSourceRelayUrl());
  const [connectingRelay, setConnectingRelay] = useState(false);
  const [relayNotice, setRelayNotice] = useState<string | null>(null);
  const searchSeqRef = useRef(0);
  const loadMoreSentinelRef = useRef<HTMLDivElement | null>(null);

  // Close expanded search tray when tapping outside or pressing Escape
  useEffect(() => {
    if (!searchExpanded) return;

    const onPointerDown = (e: PointerEvent) => {
      if (
        searchContainerRef.current &&
        !searchContainerRef.current.contains(e.target as Node)
      ) {
        setSearchExpanded(false);
      }
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setSearchExpanded(false);
        searchInputRef.current?.blur();
      }
    };

    document.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [searchExpanded]);

  const toggleGenre = (genre: string) => {
    setSelectedGenres((prev) =>
      prev.includes(genre) ? prev.filter((g) => g !== genre) : [...prev, genre],
    );
  };

  const clearFilters = () => {
    setQuery('');
    setAuthor('');
    setFormat('all');
    setSelectedGenres([]);
    setSourceId('all');
  };

  const fetchCatalogPage = useCallback(
    async (pageNum: number) => {
      const activeSource =
        sourceId !== 'all' && !enabledExtensions.some((e) => e.id === sourceId)
          ? 'all'
          : sourceId;
      const filters = {
        query,
        author,
        genres: selectedGenres,
        format,
        sourceId: activeSource,
        page: pageNum,
      };

      if (activeSource === 'all') {
        const BUILTIN_AGGREGATED_IDS = new Set([
          'mudai_all',
          'mudai_manhwa',
          'mudai_manga',
          'violet',
          'asura',
          'rizz',
          'flame',
          'manhuaplus',
          'weebcentral',
          'mangakatana',
          'mangapill',
        ]);
        const hasMudaiHub = enabledExtensions.some((e) => e.id === 'mudai_all');
        const targets = enabledExtensions.filter((e) => {
          if (pageNum > 1 && (e.type === 'local' || e.id === 'local' || e.id === 'local_pack')) {
            return false;
          }
          // When Mudai's unified hub is enabled, it already blends all 8 live engines
          // in one parallel pass — skip redundant duplicate calls while All is active.
          if (hasMudaiHub && e.id !== 'mudai_all' && BUILTIN_AGGREGATED_IDS.has(e.id)) {
            return false;
          }
          return true;
        });
        const settled = await Promise.allSettled(
          targets.map((ext) => resolveAdapter(ext.id, extensions).search(filters)),
        );
        const lists: Series[][] = [];
        let failures = 0;
        let firstErrorMessage = '';
        for (const outcome of settled) {
          if (outcome.status === 'fulfilled') {
            if (outcome.value.length > 0) lists.push(outcome.value);
          } else {
            failures += 1;
            if (!firstErrorMessage && outcome.reason instanceof Error && outcome.reason.message) {
              firstErrorMessage = outcome.reason.message;
            }
          }
        }
        // Interleave results round-robin across enabled sources so every provider is represented cleanly
        const merged: Series[] = [];
        const seenIds = new Set<string>();
        const seenTitleKeys = new Set<string>();
        const maxLen = Math.max(0, ...lists.map((l) => l.length));
        for (let idx = 0; idx < maxLen; idx++) {
          for (const list of lists) {
            const item = list[idx];
            if (!item) continue;
            if (seenIds.has(item.id)) continue;
            const normTitle = `${item.title.toLowerCase().replace(/[^a-z0-9]/g, '')}::${item.format}`;
            if (normTitle.length > 6 && seenTitleKeys.has(normTitle)) continue;
            seenIds.add(item.id);
            if (normTitle.length > 6) seenTitleKeys.add(normTitle);
            merged.push(item);
          }
        }
        return {items: merged, failures, firstErrorMessage, activeSource};
      }

      const adapter = resolveAdapter(activeSource, extensions);
      const list = await adapter.search(filters);
      return {items: list, failures: 0, firstErrorMessage: '', activeSource};
    },
    [query, author, selectedGenres, format, sourceId, enabledExtensions, extensions],
  );

  const runSearch = useCallback(async () => {
    const seq = ++searchSeqRef.current;
    if (enabledExtensions.length === 0) {
      setResults([]);
      setPage(1);
      setHasMore(false);
      setError(null);
      setLoading(false);
      return;
    }

    setLoading(true);
    setLoadingMore(false);
    setError(null);
    setPage(1);

    try {
      const {items, failures, firstErrorMessage, activeSource} = await fetchCatalogPage(1);
      if (seq !== searchSeqRef.current) return;
      setResults(items);
      const isLocalOnly = activeSource === 'local_pack' || activeSource === 'local';
      setHasMore(!isLocalOnly && items.length >= 6);
      if (items.length === 0 && failures > 0) {
        setError(
          firstErrorMessage ||
            'Could not reach enabled sources. Check your connection or open Offline Downloads.',
        );
      }
    } catch (err) {
      if (seq !== searchSeqRef.current) return;
      setResults([]);
      setHasMore(false);
      setError(err instanceof Error ? err.message : 'Unable to load catalog.');
    } finally {
      if (seq === searchSeqRef.current) {
        setLoading(false);
      }
    }
  }, [enabledExtensions.length, fetchCatalogPage]);

  const handleLoadMore = useCallback(async () => {
    if (loading || loadingMore || !hasMore) return;
    const seq = searchSeqRef.current;
    const nextPage = page + 1;
    setLoadingMore(true);
    try {
      const {items} = await fetchCatalogPage(nextPage);
      if (seq !== searchSeqRef.current) return;
      let addedCount = 0;
      setResults((prev) => {
        const seenIds = new Set(prev.map((x) => x.id));
        const seenTitles = new Set(
          prev.map((x) => `${x.title.toLowerCase().replace(/[^a-z0-9]/g, '')}::${x.format}`),
        );
        const fresh: Series[] = [];
        for (const item of items) {
          if (seenIds.has(item.id)) continue;
          const tKey = `${item.title.toLowerCase().replace(/[^a-z0-9]/g, '')}::${item.format}`;
          if (sourceId === 'all' && tKey.length > 6 && seenTitles.has(tKey)) continue;
          seenIds.add(item.id);
          if (tKey.length > 6) seenTitles.add(tKey);
          fresh.push(item);
        }
        addedCount = fresh.length;
        return fresh.length > 0 ? [...prev, ...fresh] : prev;
      });
      setPage(nextPage);
      if (addedCount === 0 || items.length < 4) {
        setHasMore(false);
      }
    } catch {
      setHasMore(false);
    } finally {
      if (seq === searchSeqRef.current) {
        setLoadingMore(false);
      }
    }
  }, [loading, loadingMore, hasMore, page, fetchCatalogPage, sourceId]);

  useEffect(() => {
    const timer = setTimeout(() => {
      void runSearch();
    }, 260);
    return () => clearTimeout(timer);
  }, [runSearch]);

  // Seamless auto-infinite scroll: automatically fetches next catalog page as the user approaches the bottom
  useEffect(() => {
    const sentinel = loadMoreSentinelRef.current;
    if (!sentinel || !hasMore || loading || loadingMore || sourceId === 'local_pack' || sourceId === 'local') {
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          void handleLoadMore();
        }
      },
      {rootMargin: '520px 0px'},
    );
    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [hasMore, loading, loadingMore, sourceId, handleLoadMore]);

  const activeFilterCount =
    (author.trim() ? 1 : 0) +
    (format !== 'all' ? 1 : 0) +
    (sourceId !== 'all' ? 1 : 0) +
    selectedGenres.length;

  const activeSourceName = useMemo(() => {
    if (sourceId === 'all') return null;
    return enabledExtensions.find((e) => e.id === sourceId)?.name || sourceId;
  }, [sourceId, enabledExtensions]);

  const hasAnyActiveCriteria = activeFilterCount > 0 || Boolean(query.trim());

  return (
    <div className="space-y-5">
      {/* Minimal Single-Bar Search with Animated Liquid Glass Pop-Up Controls */}
      {enabledExtensions.length > 0 && (
        <div ref={searchContainerRef} className="relative z-20 space-y-2.5">
        <div
          className={`liquid-search-bar liquid-hover-group flex items-center gap-2.5 rounded-[22px] px-3.5 ${
            searchExpanded
              ? 'border-white/28 shadow-[0_16px_36px_-12px_rgba(0,0,0,0.9),0_0_26px_-10px_rgba(255,255,255,0.22)]'
              : ''
          }`}
        >
          <Search
            className={`liquid-search-icon h-4 w-4 shrink-0 ${
              searchExpanded || query ? 'text-white' : 'text-[#8A8A96]'
            }`}
          />
          <input
            ref={searchInputRef}
            type="text"
            value={query}
            onFocus={() => setSearchExpanded(true)}
            onClick={() => setSearchExpanded(true)}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                setSearchExpanded(false);
                searchInputRef.current?.blur();
              }
            }}
            placeholder="Search titles, authors, genres..."
            aria-label="Search titles across enabled sources"
            aria-expanded={searchExpanded}
            className="min-h-[46px] flex-1 bg-transparent text-sm text-[#F5F7FA] placeholder-[#7C7C88] transition-colors group-hover:placeholder-[#A8A8B6] focus:outline-none min-w-0"
          />

          <div className="flex items-center gap-1 shrink-0">
            {query && (
              <motion.button
                type="button"
                initial={{opacity: 0, scale: 0.8}}
                animate={{opacity: 1, scale: 1}}
                exit={{opacity: 0, scale: 0.8}}
                whileTap={{scale: 0.9}}
                aria-label="Clear search query"
                onClick={() => {
                  setQuery('');
                  searchInputRef.current?.focus();
                }}
                className="flex h-8 w-8 items-center justify-center rounded-xl text-[#71717A] hover:text-white transition-colors"
              >
                <X className="h-4 w-4" />
              </motion.button>
            )}

            <motion.button
              type="button"
              whileHover={{scale: 1.06}}
              whileTap={{scale: 0.92}}
              onClick={() => setSearchExpanded((v) => !v)}
              aria-label={searchExpanded ? 'Hide search filters' : 'Show search filters'}
              className={`relative flex h-8 items-center gap-1.5 rounded-xl px-2.5 text-xs font-medium transition-colors ${
                searchExpanded || activeFilterCount > 0
                  ? 'text-white bg-white/[0.1]'
                  : 'text-[#A1A1AA] hover:text-white hover:bg-white/[0.06]'
              }`}
            >
              {searchExpanded ? (
                <ChevronUp className="liquid-search-icon h-4 w-4" />
              ) : (
                <SlidersHorizontal className="liquid-search-icon h-3.5 w-3.5" />
              )}
              {activeFilterCount > 0 && (
                <span className="font-mono text-[11px] font-semibold tabular-nums text-white">
                  {activeFilterCount}
                </span>
              )}
            </motion.button>
          </div>
        </div>

        {/* Quick 1-Tap Format & Extra-Source Strip */}
        {!searchExpanded && (
          <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar py-0.5 -mx-0.5 px-0.5">
            {(
              [
                ['all', 'All'],
                ['manhwa', 'Manhwa'],
                ['manga', 'Manga'],
              ] as const
            ).map(([fmtKey, label]) => {
              const active = sourceId === 'all' && format === fmtKey;
              return (
                <button
                  key={fmtKey}
                  type="button"
                  onClick={() => {
                    setSourceId('all');
                    setFormat(fmtKey);
                  }}
                  className={`inline-flex min-h-[38px] shrink-0 items-center justify-center rounded-xl px-3.5 text-xs transition-colors whitespace-nowrap ${
                    active
                      ? 'liquid-glass-accent text-white font-semibold'
                      : 'liquid-glass-subtle text-[#A1A1AA] hover:text-white font-medium'
                  }`}
                >
                  {label}
                </button>
              );
            })}
            {enabledExtensions
              .filter((ext) => ext.id !== 'mudai_all')
              .map((ext) => {
                const active = sourceId === ext.id;
                return (
                  <button
                    key={ext.id}
                    type="button"
                    onClick={() => {
                      setSourceId(ext.id);
                      setFormat('all');
                    }}
                    className={`inline-flex min-h-[38px] shrink-0 items-center justify-center rounded-xl px-3.5 text-xs transition-colors whitespace-nowrap ${
                      active
                        ? 'liquid-glass-accent text-white font-semibold'
                        : 'liquid-glass-subtle text-[#A1A1AA] hover:text-white font-medium'
                    }`}
                  >
                    {ext.name}
                  </button>
                );
              })}
          </div>
        )}

        {/* Animated Liquid Glass Pop-Up Search & Filter Tray (appears only when search is tapped) */}
        <AnimatePresence initial={false}>
          {searchExpanded && (
            <motion.div
              key="discover-search-popup"
              initial={{opacity: 0, y: -10, scale: 0.985}}
              animate={{opacity: 1, y: 0, scale: 1}}
              exit={{opacity: 0, y: -8, scale: 0.985}}
              transition={SPRING_PANEL}
              className="origin-top"
            >
              <div className="liquid-glass rounded-[26px] p-4 sm:p-5 space-y-4">
                {/* 1. Sources Selector (smooth borderless glow, horizontal scroll on mobile) */}
                <motion.div
                  initial={{opacity: 0, y: 6}}
                  animate={{opacity: 1, y: 0}}
                  transition={{duration: 0.2, delay: 0.03, ease: EASE_FLOW}}
                  className="space-y-2"
                >
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-medium tracking-wide text-[#71717A]">
                      Sources
                    </span>
                    {sourceId !== 'all' && (
                      <button
                        type="button"
                        onClick={() => setSourceId('all')}
                        className="text-[11px] text-[#A1A1AA] hover:text-white transition-colors"
                      >
                        All sources
                      </button>
                    )}
                  </div>
                  <div className="flex items-center gap-1 overflow-x-auto no-scrollbar pb-0.5">
                    {[
                      {id: 'all', name: 'All Sources'},
                      ...enabledExtensions.map((ext) => ({id: ext.id, name: ext.name})),
                    ].map((src) => {
                      const active = sourceId === src.id;
                      return (
                        <motion.button
                          key={src.id}
                          type="button"
                          whileTap={{scale: 0.96}}
                          onClick={() => setSourceId(src.id)}
                          className={`relative inline-flex min-h-[34px] items-center justify-center rounded-full px-3.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                            active ? 'text-white font-semibold' : 'text-[#A1A1AA] hover:text-[#F4F4F5]'
                          }`}
                        >
                          {active && (
                            <motion.span
                              layoutId="discover-source-glow"
                              transition={SPRING_GLOW}
                              className="liquid-segment-thumb inset-0 rounded-full"
                            />
                          )}
                          <span
                            className={`relative z-10 ${active ? 'liquid-segment-label-active' : ''}`}
                          >
                            {src.name}
                          </span>
                        </motion.button>
                      );
                    })}
                  </div>
                </motion.div>

                {/* 2. Author Input & Format Switch */}
                <motion.div
                  initial={{opacity: 0, y: 6}}
                  animate={{opacity: 1, y: 0}}
                  transition={{duration: 0.22, delay: 0.06, ease: EASE_FLOW}}
                  className="grid grid-cols-1 gap-3 sm:grid-cols-[1fr_auto] sm:items-center border-t border-white/[0.08] pt-3.5"
                >
                  <div className="relative flex items-center rounded-2xl bg-white/[0.04] border border-white/[0.08] px-3 focus-within:border-white/25 transition-colors">
                    <UserIcon className="h-3.5 w-3.5 shrink-0 text-[#71717A]" />
                    <input
                      type="text"
                      value={author}
                      onChange={(e) => setAuthor(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') setSearchExpanded(false);
                      }}
                      placeholder="Filter by author..."
                      className="min-h-[38px] flex-1 bg-transparent pl-2.5 pr-2 text-xs text-[#F5F7FA] placeholder-[#71717A] focus:outline-none min-w-0"
                    />
                    {author && (
                      <button
                        type="button"
                        aria-label="Clear author filter"
                        onClick={() => setAuthor('')}
                        className="p-1 text-[#71717A] hover:text-white"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>

                  <div className="liquid-segment-track inline-flex items-center gap-0.5 rounded-full p-[3px]">
                    {(
                      [
                        ['all', 'All'],
                        ['manhwa', 'Manhwa'],
                        ['manga', 'Manga'],
                      ] as const
                    ).map(([val, label]) => {
                      const active = format === val;
                      return (
                        <motion.button
                          key={val}
                          type="button"
                          whileTap={{scale: 0.96}}
                          onClick={() => setFormat(val)}
                          className={`relative inline-flex flex-1 sm:flex-none min-h-[32px] items-center justify-center rounded-full px-3.5 text-xs font-medium transition-colors whitespace-nowrap ${
                            active ? 'text-white font-semibold' : 'text-[#A1A1AA] hover:text-[#F4F4F5]'
                          }`}
                        >
                          {active && (
                            <motion.span
                              layoutId="discover-format-glow"
                              transition={SPRING_GLOW}
                              className="liquid-segment-thumb inset-0 rounded-full"
                            />
                          )}
                          <span
                            className={`relative z-10 ${active ? 'liquid-segment-label-active' : ''}`}
                          >
                            {label}
                          </span>
                        </motion.button>
                      );
                    })}
                  </div>
                </motion.div>

                {/* 3. Genres */}
                <motion.div
                  initial={{opacity: 0, y: 6}}
                  animate={{opacity: 1, y: 0}}
                  transition={{duration: 0.24, delay: 0.09, ease: EASE_FLOW}}
                  className="border-t border-white/[0.08] pt-3.5 space-y-2"
                >
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-medium tracking-wide text-[#71717A]">
                      Genres
                      {selectedGenres.length > 0 && (
                        <span className="ml-1.5 font-mono text-[#D4D4D8] tabular-nums">
                          · {selectedGenres.length}
                        </span>
                      )}
                    </span>
                    {selectedGenres.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setSelectedGenres([])}
                        className="text-[11px] text-[#A1A1AA] hover:text-white transition-colors"
                      >
                        Clear genres
                      </button>
                    )}
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {ALL_GENRES.map((genre) => {
                      const active = selectedGenres.includes(genre);
                      return (
                        <motion.button
                          key={genre}
                          type="button"
                          whileTap={{scale: 0.94}}
                          onClick={() => toggleGenre(genre)}
                          className={`inline-flex min-h-[32px] items-center justify-center rounded-xl px-2.5 text-xs font-medium transition-all whitespace-nowrap ${
                            active
                              ? 'bg-white/[0.15] text-white shadow-[0_0_16px_-4px_rgba(255,255,255,0.42)]'
                              : 'bg-white/[0.04] text-[#94A3B8] hover:bg-white/[0.08] hover:text-white'
                          }`}
                        >
                          {genre}
                        </motion.button>
                      );
                    })}
                  </div>
                </motion.div>

                {/* 4. Tray Footer: Reset & Done */}
                <motion.div
                  initial={{opacity: 0}}
                  animate={{opacity: 1}}
                  transition={{duration: 0.2, delay: 0.12}}
                  className="flex items-center justify-between gap-2 border-t border-white/[0.08] pt-3"
                >
                  {hasAnyActiveCriteria ? (
                    <button
                      type="button"
                      onClick={clearFilters}
                      className="text-xs font-medium text-[#A1A1AA] hover:text-white transition-colors"
                    >
                      Reset all
                    </button>
                  ) : (
                    <span className="text-[11px] text-[#71717A]">
                      Tap outside or press Done to browse
                    </span>
                  )}
                  <motion.button
                    type="button"
                    whileTap={{scale: 0.95}}
                    onClick={() => setSearchExpanded(false)}
                    className="liquid-glass-accent inline-flex min-h-[34px] items-center justify-center rounded-xl px-4 text-xs font-semibold text-white"
                  >
                    Done
                  </motion.button>
                </motion.div>
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Minimal Single-Line Results Meta & Quiet Controls */}
        <div className="flex items-center justify-between gap-2 px-1 pt-0.5 text-xs">
          <div className="flex items-center gap-2 min-w-0 truncate text-[#71717A]">
            {loading ? (
              <span>Searching...</span>
            ) : (
              <span className="truncate">
                <span className="font-mono text-[#F5F7FA] tabular-nums">{results.length}</span>{' '}
                titles
                {activeSourceName ? ` · ${activeSourceName}` : ''}
                {format !== 'all' ? ` · ${format === 'manhwa' ? 'Manhwa' : 'Manga'}` : ''}
                {author.trim() ? ` · ${author.trim()}` : ''}
                {selectedGenres.length ? ` · ${selectedGenres.join(', ')}` : ''}
              </span>
            )}
            {activeFilterCount > 0 && !searchExpanded && (
              <button
                type="button"
                onClick={clearFilters}
                className="shrink-0 text-[11px] font-medium text-[#D4D4D8] hover:text-white transition-colors"
              >
                Clear
              </button>
            )}
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <button
              type="button"
              role="switch"
              aria-checked={settings.preferEnglishTitles}
              onClick={() =>
                void updateSettings({preferEnglishTitles: !settings.preferEnglishTitles})
              }
              className="inline-flex min-h-[32px] items-center gap-1.5 text-xs font-medium text-[#A1A1AA] hover:text-white transition-colors whitespace-nowrap"
            >
              <Languages className="h-3.5 w-3.5" />
              <span>{settings.preferEnglishTitles ? 'EN' : 'JP·KR'}</span>
            </button>

            <button
              type="button"
              onClick={() => void runSearch()}
              aria-label="Refresh catalog"
              className="inline-flex min-h-[32px] items-center gap-1.5 text-xs font-medium text-[#A1A1AA] hover:text-white transition-colors"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span className="hidden sm:inline">Refresh</span>
            </button>
          </div>
        </div>
      </div>
      )}

      {/* Results Grid */}
      {enabledExtensions.length === 0 ? (
        <div className="liquid-glass rounded-3xl px-6 py-14 text-center space-y-4">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl border border-white/12 bg-white/[0.06] text-[#E4E4E7]">
            <Layers className="h-5 w-5" />
          </div>
          <div className="space-y-1.5 max-w-md mx-auto">
            <p className="text-base font-semibold text-[#F5F7FA]">No sources installed yet</p>
            <p className="text-sm text-[#94A3B8] leading-relaxed">
              Open Sources and click Install on Mudai to unlock manhwa and manga here, or add your own repository.
            </p>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1">
            {onOpenSources && (
              <motion.button
                type="button"
                whileTap={{scale: 0.96}}
                onClick={onOpenSources}
                className="liquid-glass-accent inline-flex min-h-[44px] items-center gap-2 rounded-xl px-5 text-sm font-semibold text-white"
              >
                <Layers className="h-4 w-4" />
                <span>Open Sources</span>
              </motion.button>
            )}
            {onOpenDownloads && (
              <button
                type="button"
                onClick={onOpenDownloads}
                className="liquid-glass-subtle inline-flex min-h-[44px] items-center gap-2 rounded-xl px-5 text-sm font-medium text-[#F5F7FA] hover:text-white transition-colors"
              >
                <HardDrive className="h-4 w-4 text-[#D4D4D8]" />
                <span>Offline Downloads</span>
              </button>
            )}
          </div>
        </div>
      ) : loading ? (
        <div className="grid grid-cols-2 gap-x-3.5 gap-y-5 sm:grid-cols-3 sm:gap-x-4 sm:gap-y-6 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6">
          {Array.from({length: 10}).map((_, i) => (
            <div key={i} className="space-y-2.5">
              <div className="flex aspect-[3/4] w-full items-center justify-center rounded-2xl bg-white/[0.04]">
                <BookOpen className="h-7 w-7 text-[#64748B]/55 animate-pulse" strokeWidth={1.5} />
              </div>
              <div className="h-3.5 w-3/4 animate-pulse rounded bg-white/[0.04]" />
              <div className="h-3 w-1/2 animate-pulse rounded bg-white/[0.04]" />
            </div>
          ))}
        </div>
      ) : error ? (
        <div className="liquid-glass rounded-3xl p-8 sm:p-10 text-center space-y-4">
          <div className="space-y-1.5 max-w-md mx-auto">
            <p className="text-base font-semibold text-[#F5F7FA]">Source unavailable</p>
            <p className="text-sm text-[#94A3B8] leading-relaxed">{error}</p>
          </div>

          {isStaticGitHubHost() && (
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                if (!relayInput.trim() || connectingRelay) return;
                setConnectingRelay(true);
                setRelayNotice(null);
                try {
                  const check = await testSourceRelayUrl(relayInput);
                  if (!check.ok) {
                    setRelayNotice(check.message);
                    return;
                  }
                  setSourceRelayUrl(check.normalized);
                  setRelayInput(check.normalized);
                  setRelayNotice('Connected! Loading catalog...');
                  await runSearch();
                } finally {
                  setConnectingRelay(false);
                }
              }}
              className="mx-auto max-w-md space-y-2.5 pt-1 text-left"
            >
              <label
                htmlFor="discover-relay-url"
                className="block text-xs font-medium text-[#CBD5E1]"
              >
                Paste your Vercel Mudai URL to enable live sources on GitHub Pages
              </label>
              <div className="flex flex-col gap-2 sm:flex-row">
                <input
                  id="discover-relay-url"
                  type="url"
                  value={relayInput}
                  onChange={(e) => setRelayInput(e.target.value)}
                  placeholder="https://mudai-nine.vercel.app"
                  className="liquid-glass-subtle min-h-[44px] flex-1 rounded-xl px-3.5 text-sm text-[#F5F7FA] placeholder-[#71717A] focus:border-white/30 focus:outline-none"
                />
                <button
                  type="submit"
                  disabled={connectingRelay || !relayInput.trim()}
                  className="liquid-glass-accent min-h-[44px] rounded-xl px-4 text-xs font-semibold text-white disabled:opacity-50 whitespace-nowrap"
                >
                  {connectingRelay ? 'Connecting...' : 'Connect & Retry'}
                </button>
              </div>
              {relayNotice && (
                <p className="text-xs text-[#CBD5E1]">{relayNotice}</p>
              )}
            </form>
          )}

          <div className="flex flex-wrap items-center justify-center gap-3 pt-1">
            <button
              type="button"
              onClick={() => void runSearch()}
              className="liquid-glass-accent min-h-[44px] rounded-xl px-5 text-sm font-semibold text-white"
            >
              Retry
            </button>
            {onOpenDownloads && (
              <button
                type="button"
                onClick={onOpenDownloads}
                className="liquid-glass-subtle inline-flex min-h-[44px] items-center gap-2 rounded-xl px-5 text-sm font-medium text-[#F5F7FA] hover:text-white transition-colors"
              >
                <HardDrive className="h-4 w-4 text-[#D4D4D8]" />
                <span>Offline Downloads</span>
              </button>
            )}
          </div>
        </div>
      ) : results.length === 0 ? (
        <div className="liquid-glass rounded-3xl p-10 text-center">
          <BookOpen className="mx-auto mb-3 h-8 w-8 text-[#64748B]" strokeWidth={1.5} />
          <p className="text-base font-semibold text-[#F5F7FA]">No matching titles</p>
          <p className="mt-1.5 text-sm text-[#94A3B8]">
            Try broadening your genre filters, author name, or switching sources.
          </p>
          <button
            type="button"
            onClick={clearFilters}
            className="liquid-glass-accent mt-5 min-h-[44px] rounded-xl px-5 text-sm font-semibold text-white"
          >
            Reset Filters
          </button>
        </div>
      ) : (
        <div className="space-y-6">
          <div className="grid grid-cols-2 gap-x-3.5 gap-y-5 sm:grid-cols-3 sm:gap-x-4 sm:gap-y-6 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6">
            {results.map((item) => {
              const inLib = Boolean(library[item.id]);
              const sourceLabel =
                extensions.find((e) => e.id === item.sourceId)?.name || item.sourceId;
              const displayTitle = getDisplayTitle(item, settings.preferEnglishTitles);

              const cardBody = (
                <>
                  <div className="relative aspect-[3/4] w-full shrink-0 overflow-hidden rounded-[22px] border border-white/14 bg-white/[0.04] shadow-[0_16px_34px_-12px_rgba(0,0,0,0.88)] group-hover:border-white/28 transition-colors">
                    <button
                      type="button"
                      onClick={() => onSelectSeries(item)}
                      className="block h-full w-full text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/40"
                    >
                      <CoverImage
                        src={item.coverUrl}
                        alt={displayTitle}
                        className="h-full w-full"
                      />
                    </button>
                    <span aria-hidden="true" className="liquid-cover-sheen" />

                    <button
                      type="button"
                      aria-label={inLib ? 'Saved in library' : 'Add to library'}
                      onClick={() => void addOrUpdateLibrary(item, {shelf: 'plan_to_read'})}
                      className={`absolute top-2.5 right-2.5 flex h-10 w-10 items-center justify-center rounded-xl border active:scale-90 transition-transform ${
                        inLib
                          ? 'border-indigo-300/50 bg-indigo-500/80 text-white shadow-md'
                          : 'border-white/18 bg-black/78 text-[#E4E4E7] hover:bg-white/20 hover:text-white'
                      }`}
                    >
                      {inLib ? (
                        <BookmarkCheck className="h-[18px] w-[18px]" />
                      ) : (
                        <BookmarkPlus className="h-[18px] w-[18px]" />
                      )}
                    </button>
                  </div>

                  <button
                    type="button"
                    onClick={() => onSelectSeries(item)}
                    className="mt-2.5 block w-full min-w-0 space-y-1 px-0.5 text-left"
                  >
                    <h3 className="block w-full line-clamp-2 text-[15px] font-semibold leading-[1.32] text-[#F5F7FA] break-words">
                      {displayTitle}
                    </h3>
                    <p className="block w-full truncate text-[13px] leading-normal text-[#A8B0C2]">
                      {item.author} · {item.format === 'manhwa' ? 'Manhwa' : 'Manga'}
                    </p>
                    <p className="block w-full truncate text-xs leading-normal text-[#80889B]">
                      {sourceLabel}
                      {item.genres.length ? ` · ${item.genres.slice(0, 2).join(', ')}` : ''}
                    </p>
                  </button>
                </>
              );

              return (
                <div
                  key={`${item.sourceId}_${item.id}`}
                  className="liquid-hover-group group flex w-full min-w-0 flex-col"
                >
                  {cardBody}
                </div>
              );
            })}
          </div>

          {hasMore && sourceId !== 'local_pack' && sourceId !== 'local' && (
            <div ref={loadMoreSentinelRef} className="flex justify-center pt-2 pb-4">
              <motion.button
                type="button"
                whileTap={{scale: 0.96}}
                disabled={loadingMore}
                onClick={() => void handleLoadMore()}
                className="liquid-glass-subtle inline-flex min-h-[50px] items-center gap-2 rounded-2xl px-6 text-sm font-semibold text-[#F4F4F5] hover:border-white/30 hover:bg-white/[0.08] hover:text-white disabled:opacity-50 transition-all"
              >
                <RefreshCw className={`h-4 w-4 ${loadingMore ? 'animate-spin' : ''}`} />
                <span>{loadingMore ? 'Loading more titles...' : 'Load More Titles'}</span>
              </motion.button>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
