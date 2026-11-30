import React, {useCallback, useEffect, useMemo, useState} from 'react';
import {AnimatePresence, motion} from 'motion/react';
import {
  BookmarkCheck,
  BookmarkPlus,
  HardDrive,
  Languages,
  RefreshCw,
  Search,
  SlidersHorizontal,
  User as UserIcon,
  X,
} from 'lucide-react';
import {CoverImage} from '../components/CoverImage';
import {useApp} from '../context/AppContext';
import {
  ALL_GENRES,
  getDisplayTitle,
  resolveAdapter,
} from '../services/sourceRegistry';
import type {Series, SeriesFormat} from '../types/reader';

interface DiscoverViewProps {
  onSelectSeries: (series: Series) => void;
  onOpenDownloads?: () => void;
  initialSourceId?: string;
}

const EASE_FLOW = [0.16, 1, 0.3, 1] as const;

export const DiscoverView: React.FC<DiscoverViewProps> = ({
  onSelectSeries,
  onOpenDownloads,
  initialSourceId,
}) => {
  const {extensions, library, settings, updateSettings, addOrUpdateLibrary} = useApp();

  const enabledExtensions = useMemo(
    () => extensions.filter((e) => e.enabled),
    [extensions],
  );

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
  const [showFilters, setShowFilters] = useState(false);

  const [results, setResults] = useState<Series[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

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
  };

  const runSearch = useCallback(async () => {
    setLoading(true);
    setError(null);
    const filters = {query, author, genres: selectedGenres, format, sourceId};

    try {
      if (sourceId === 'all') {
        const targets = enabledExtensions.length ? enabledExtensions : extensions.slice(0, 1);
        const settled = await Promise.allSettled(
          targets.map((ext) => resolveAdapter(ext.id, extensions).search(filters)),
        );
        const merged: Series[] = [];
        const seenIds = new Set<string>();
        let failures = 0;
        for (const outcome of settled) {
          if (outcome.status === 'fulfilled') {
            for (const item of outcome.value) {
              if (!seenIds.has(item.id)) {
                seenIds.add(item.id);
                merged.push(item);
              }
            }
          } else {
            failures += 1;
          }
        }
        setResults(merged);
        if (merged.length === 0 && failures === targets.length) {
          setError('Could not reach enabled sources. Check your connection or open Offline Downloads.');
        }
      } else {
        const adapter = resolveAdapter(sourceId, extensions);
        const list = await adapter.search(filters);
        setResults(list);
      }
    } catch (err) {
      setResults([]);
      setError(err instanceof Error ? err.message : 'Unable to load catalog.');
    } finally {
      setLoading(false);
    }
  }, [query, author, selectedGenres, format, sourceId, enabledExtensions, extensions]);

  useEffect(() => {
    const timer = setTimeout(() => {
      void runSearch();
    }, 260);
    return () => clearTimeout(timer);
  }, [runSearch]);

  const activeFilterCount =
    (author.trim() ? 1 : 0) + (format !== 'all' ? 1 : 0) + selectedGenres.length;

  return (
    <div className="space-y-6">
      {/* Search & Author Filter Bar */}
      <div className="space-y-3">
        <div className="grid grid-cols-1 gap-2.5 md:grid-cols-[1fr_240px_auto]">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#64748B]" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search titles across enabled sources..."
              className="liquid-glass-subtle min-h-[46px] w-full rounded-2xl pl-10 pr-9 text-sm text-[#F4F4F5] placeholder-[#71717A] focus:border-white/30 focus:outline-none transition-colors"
            />
            {query && (
              <button
                type="button"
                aria-label="Clear search query"
                onClick={() => setQuery('')}
                className="absolute right-2 top-1/2 -translate-y-1/2 p-1.5 text-[#71717A] hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            )}
          </div>

          <div className="relative">
            <UserIcon className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#71717A]" />
            <input
              type="text"
              value={author}
              onChange={(e) => setAuthor(e.target.value)}
              placeholder="Filter by author..."
              className="liquid-glass-subtle min-h-[46px] w-full rounded-2xl pl-10 pr-8 text-sm text-[#F4F4F5] placeholder-[#71717A] focus:border-white/30 focus:outline-none transition-colors"
            />
            {author && (
              <button
                type="button"
                aria-label="Clear author filter"
                onClick={() => setAuthor('')}
                className="absolute right-2 top-1/2 -translate-y-1/2 p-1.5 text-[#71717A] hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            )}
          </div>

          <button
            type="button"
            onClick={() => setShowFilters((v) => !v)}
            className={`inline-flex min-h-[46px] items-center justify-center gap-2 rounded-2xl border px-4 text-xs font-semibold transition-colors whitespace-nowrap ${
              showFilters || activeFilterCount > 0
                ? 'liquid-glass-accent text-white'
                : 'liquid-glass-subtle text-[#D4D4D8] hover:text-white'
            }`}
          >
            <SlidersHorizontal className="h-4 w-4" />
            <span>Genres &amp; Format</span>
            {activeFilterCount > 0 && (
              <span className="font-mono tabular-nums text-white">({activeFilterCount})</span>
            )}
          </button>
        </div>

        {/* Source Selector Row */}
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
            <button
              type="button"
              onClick={() => setSourceId('all')}
              className={`min-h-[38px] rounded-xl px-3.5 text-xs font-medium transition-all whitespace-nowrap shrink-0 ${
                sourceId === 'all'
                  ? 'liquid-glass-accent text-white'
                  : 'liquid-glass-subtle text-[#94A3B8] hover:text-white'
              }`}
            >
              All Sources
            </button>
            {enabledExtensions.map((ext) => (
              <button
                key={ext.id}
                type="button"
                onClick={() => setSourceId(ext.id)}
                className={`min-h-[38px] rounded-xl px-3.5 text-xs font-medium transition-all whitespace-nowrap shrink-0 ${
                  sourceId === ext.id
                    ? 'liquid-glass-accent text-white'
                    : 'liquid-glass-subtle text-[#94A3B8] hover:text-white'
                }`}
              >
                {ext.name}
              </button>
            ))}
          </div>

          {activeFilterCount > 0 && (
            <button
              type="button"
              onClick={clearFilters}
              className="text-xs font-medium text-[#D4D4D8] hover:text-white hover:underline whitespace-nowrap shrink-0"
            >
              Clear filters
            </button>
          )}
        </div>

        {/* Animated Liquid Glass Expandable Genre & Format Filter Panel */}
        <AnimatePresence initial={false}>
          {showFilters && (
            <motion.div
              initial={{opacity: 0, height: 0}}
              animate={{opacity: 1, height: 'auto'}}
              exit={{opacity: 0, height: 0}}
              transition={{duration: 0.22, ease: EASE_FLOW}}
              className="overflow-hidden"
            >
              <div className="liquid-glass rounded-3xl p-4 sm:p-5 space-y-4">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-xs font-medium text-[#94A3B8] mr-1">Format:</span>
                  {(
                    [
                      ['all', 'All Formats'],
                      ['manhwa', 'Manhwa (Long Strip)'],
                      ['manga', 'Manga (Paged)'],
                    ] as const
                  ).map(([val, label]) => (
                    <button
                      key={val}
                      type="button"
                      onClick={() => setFormat(val)}
                      className={`min-h-[36px] rounded-xl px-3 text-xs font-medium transition-colors whitespace-nowrap ${
                        format === val
                          ? 'bg-white text-black'
                          : 'bg-white/[0.05] text-[#94A3B8] hover:text-white'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>

                <div>
                  <p className="text-xs font-medium text-[#94A3B8] mb-2">Genres</p>
                  <div className="flex flex-wrap gap-1.5">
                    {ALL_GENRES.map((genre) => {
                      const active = selectedGenres.includes(genre);
                      return (
                        <button
                          key={genre}
                          type="button"
                          onClick={() => toggleGenre(genre)}
                          className={`min-h-[36px] rounded-xl px-3 text-xs font-medium transition-colors whitespace-nowrap ${
                            active
                              ? 'liquid-glass-accent text-white'
                              : 'bg-white/[0.05] text-[#94A3B8] hover:text-white'
                          }`}
                        >
                          {genre}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      {/* Results Header + Title Language Switch (EN vs JP/KR) */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 pb-2.5">
        <p className="text-xs text-[#94A3B8]">
          {loading ? (
            'Searching enabled sources...'
          ) : (
            <>
              <span className="font-mono text-[#F5F7FA] tabular-nums">{results.length}</span> titles
              {author.trim() ? ` · Author: ${author.trim()}` : ''}
              {selectedGenres.length ? ` · ${selectedGenres.join(', ')}` : ''}
            </>
          )}
        </p>

        <div className="flex items-center gap-2">
          <button
            type="button"
            role="switch"
            aria-checked={settings.preferEnglishTitles}
            onClick={() =>
              void updateSettings({preferEnglishTitles: !settings.preferEnglishTitles})
            }
            className={`inline-flex min-h-[36px] items-center gap-1.5 rounded-xl border px-3 text-xs font-medium transition-colors whitespace-nowrap ${
              settings.preferEnglishTitles
                ? 'border-white/25 bg-white/12 text-white'
                : 'liquid-glass-subtle text-[#D4D4D8] hover:text-white'
            }`}
          >
            <Languages className="h-3.5 w-3.5" />
            <span>{settings.preferEnglishTitles ? 'EN Titles' : 'JP · KR Titles'}</span>
          </button>

          <button
            type="button"
            onClick={() => void runSearch()}
            aria-label="Refresh catalog"
            className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg px-2.5 text-xs text-[#94A3B8] hover:text-white transition-colors"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>
        </div>
      </div>

      {/* Results Grid */}
      {loading ? (
        <div className="grid grid-cols-2 gap-x-4 gap-y-6 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-5">
          {Array.from({length: 10}).map((_, i) => (
            <div key={i} className="space-y-2.5">
              <div className="aspect-[3/4] w-full animate-pulse rounded-2xl bg-white/[0.04]" />
              <div className="h-3.5 w-3/4 animate-pulse rounded bg-white/[0.04]" />
              <div className="h-3 w-1/2 animate-pulse rounded bg-white/[0.04]" />
            </div>
          ))}
        </div>
      ) : error ? (
        <div className="liquid-glass rounded-3xl p-10 text-center">
          <p className="text-base font-semibold text-[#F5F7FA]">Source unavailable</p>
          <p className="mt-1.5 text-sm text-[#94A3B8]">{error}</p>
          <div className="mt-5 flex items-center justify-center gap-3">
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
        <div className="grid grid-cols-2 gap-x-4 gap-y-6 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-5">
          {results.map((item) => {
            const inLib = Boolean(library[item.id]);
            const sourceLabel =
              extensions.find((e) => e.id === item.sourceId)?.name || item.sourceId;
            const displayTitle = getDisplayTitle(item, settings.preferEnglishTitles);

            return (
              <motion.div
                key={`${item.sourceId}_${item.id}`}
                whileHover={{y: -3}}
                transition={{duration: 0.18, ease: EASE_FLOW}}
                className="group flex flex-col"
              >
                <div className="relative aspect-[3/4] w-full overflow-hidden rounded-2xl border border-white/12 bg-white/[0.03] shadow-[0_14px_30px_-12px_rgba(0,0,0,0.85)] group-hover:border-white/22 transition-colors">
                  <button
                    type="button"
                    onClick={() => onSelectSeries(item)}
                    className="block h-full w-full text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/40"
                  >
                    <CoverImage
                      src={item.coverUrl}
                      alt={displayTitle}
                      className="h-full w-full transition-transform duration-300 group-hover:scale-[1.035]"
                    />
                  </button>

                  <motion.button
                    type="button"
                    whileTap={{scale: 0.9}}
                    aria-label={inLib ? 'Saved in library' : 'Add to library'}
                    onClick={() => void addOrUpdateLibrary(item, {shelf: 'plan_to_read'})}
                    className={`absolute top-2.5 right-2.5 flex h-9 w-9 items-center justify-center rounded-xl backdrop-blur-xl border transition-colors ${
                      inLib
                        ? 'border-white/40 bg-white/25 text-white'
                        : 'border-white/15 bg-black/55 text-[#E4E4E7] hover:bg-white/20 hover:text-white'
                    }`}
                  >
                    {inLib ? (
                      <BookmarkCheck className="h-4 w-4" />
                    ) : (
                      <BookmarkPlus className="h-4 w-4" />
                    )}
                  </motion.button>
                </div>

                <button
                  type="button"
                  onClick={() => onSelectSeries(item)}
                  className="mt-2.5 text-left"
                >
                  <h3 className="line-clamp-1 text-sm font-semibold text-[#F4F4F5] group-hover:text-white transition-colors">
                    {displayTitle}
                  </h3>
                  <p className="mt-0.5 line-clamp-1 text-xs text-[#94A3B8]">
                    {item.author} · {item.format === 'manhwa' ? 'Manhwa' : 'Manga'}
                  </p>
                  <p className="mt-0.5 line-clamp-1 text-[11px] text-[#64748B]">
                    {sourceLabel}
                    {item.genres.length ? ` · ${item.genres.slice(0, 2).join(', ')}` : ''}
                  </p>
                </button>
              </motion.div>
            );
          })}
        </div>
      )}
    </div>
  );
};
