import React, {useMemo, useState} from 'react';
import {motion} from 'motion/react';
import {
  ArrowUpDown,
  Compass,
  HardDrive,
  Heart,
  Layers,
  Play,
  Search,
} from 'lucide-react';
import {CoverImage} from '../components/CoverImage';
import {useApp} from '../context/AppContext';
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
type SortKey = 'recent' | 'title' | 'unread';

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
  const {library, extensions, offlineChapters, settings} = useApp();
  const [activeFilter, setActiveFilter] = useState<LibraryFilter>('all');
  const [sortBy, setSortBy] = useState<SortKey>('recent');
  const [searchQuery, setSearchQuery] = useState('');

  const allItems = useMemo(() => Object.values(library), [library]);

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
    const q = searchQuery.trim().toLowerCase();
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
      if (q) {
        const hit =
          item.title.toLowerCase().includes(q) ||
          (item.englishTitle?.toLowerCase().includes(q) ?? false) ||
          (item.originalTitle?.toLowerCase().includes(q) ?? false) ||
          item.author.toLowerCase().includes(q) ||
          item.genres.some((g) => g.toLowerCase().includes(q));
        if (!hit) return false;
      }
      return true;
    });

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
    return list;
  }, [allItems, activeFilter, downloadedSeriesIds, searchQuery, sortBy, settings.preferEnglishTitles]);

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
    <div className="space-y-8">
      {/* Dominant Focal Anchor: Continue Reading */}
      {continueItem && (
        <section aria-label="Continue reading">
          <div className="liquid-hover-group liquid-glass relative overflow-hidden rounded-3xl p-5 sm:p-7">
            <div className="grid grid-cols-1 gap-5 sm:grid-cols-[136px_1fr] sm:items-center">
              <button
                type="button"
                onClick={() => onSelectSeries(libraryItemToSeries(continueItem))}
                className="relative mx-auto sm:mx-0 block w-32 sm:w-[136px] shrink-0 overflow-hidden rounded-2xl text-left group"
              >
                <span aria-hidden="true" className="liquid-cover-sheen" />
                <CoverImage
                  src={continueItem.coverUrl}
                  alt={getDisplayTitle(continueItem, settings.preferEnglishTitles)}
                  priority
                  className="aspect-[3/4] w-full rounded-2xl border border-white/10 transition-transform duration-500 ease-out group-hover:scale-[1.03]"
                />
              </button>

              <div className="flex flex-col min-w-0">
                <p className="text-xs font-medium text-[#A1A1AA]">
                  Continue reading · {continueItem.format === 'manhwa' ? 'Long Strip' : 'Manga'}
                </p>
                <h2 className="liquid-hover-glow mt-1.5 text-2xl sm:text-3xl font-bold tracking-tight text-[#F5F7FA]">
                  {getDisplayTitle(continueItem, settings.preferEnglishTitles)}
                </h2>
                <p className="mt-1 text-sm text-[#94A3B8]">
                  {continueItem.author}
                  {continueItem.genres.length ? ` · ${continueItem.genres.slice(0, 3).join(' · ')}` : ''}
                </p>

                {/* Progress Bar & Numeric Readout */}
                <div className="mt-4 max-w-md">
                  <div className="flex items-center justify-between text-xs text-[#94A3B8] mb-1.5">
                    <span className="font-mono tabular-nums">
                      {continueItem.lastChapterNumber
                        ? `Ch. ${continueItem.lastChapterNumber}`
                        : 'Not started'}
                      {continueItem.totalPages > 0
                        ? ` · Page ${continueItem.lastPage + 1}/${continueItem.totalPages}`
                        : ''}
                    </span>
                    <span className="font-mono tabular-nums">
                      {continueItem.readChapterIds.length}/{Math.max(continueItem.totalChapters, continueItem.readChapterIds.length)} ch
                    </span>
                  </div>
                  <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/10">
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

                <div className="mt-5 flex flex-wrap items-center gap-3">
                  <motion.button
                    type="button"
                    whileTap={{scale: 0.97}}
                    onClick={() => onQuickResume(continueItem)}
                    className="liquid-glass-accent inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl px-5 text-sm font-semibold text-white whitespace-nowrap"
                  >
                    <Play className="h-4 w-4 fill-current" />
                    <span>
                      {continueItem.lastChapterNumber
                        ? `Resume Ch. ${continueItem.lastChapterNumber}`
                        : 'Start Reading'}
                    </span>
                  </motion.button>
                  <button
                    type="button"
                    onClick={() => onSelectSeries(libraryItemToSeries(continueItem))}
                    className="liquid-glass-subtle inline-flex min-h-[44px] items-center justify-center rounded-xl px-4 text-sm font-medium text-[#F5F7FA] hover:text-white transition-colors whitespace-nowrap"
                  >
                    Chapters &amp; Info
                  </button>
                </div>
              </div>
            </div>
          </div>
        </section>
      )}

      {/* Shelf Filters + Local Filter Search & Sort */}
      <section aria-label="Library shelves" className="space-y-4">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="liquid-segment-track inline-flex items-center gap-0.5 rounded-full p-[3px] overflow-x-auto no-scrollbar max-w-full">
            {filterTabs.map((tab) => {
              const active = activeFilter === tab.id;
              return (
                <motion.button
                  key={tab.id}
                  type="button"
                  whileTap={{scale: 0.96}}
                  onClick={() => setActiveFilter(tab.id)}
                  className={`relative min-h-[36px] rounded-full px-3.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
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
                    {tab.label}
                    <span
                      className={`ml-1.5 font-mono tabular-nums ${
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

          <div className="flex items-center gap-2">
            <div className="liquid-search-bar liquid-hover-group flex flex-1 items-center gap-2.5 rounded-2xl px-3.5 lg:w-60">
              <Search className="liquid-search-icon h-4 w-4 shrink-0 text-[#8A8A96]" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Filter library..."
                aria-label="Filter library"
                className="min-h-[44px] w-full bg-transparent text-sm text-[#F4F4F5] placeholder-[#7C7C88] focus:outline-none min-w-0"
              />
            </div>

            <motion.button
              type="button"
              whileTap={{scale: 0.96}}
              onClick={() =>
                setSortBy((prev) =>
                  prev === 'recent' ? 'title' : prev === 'title' ? 'unread' : 'recent',
                )
              }
              className="liquid-search-bar liquid-hover-group inline-flex min-h-[44px] items-center gap-1.5 rounded-2xl px-3.5 text-xs font-medium text-[#CBD5E1] hover:text-white whitespace-nowrap shrink-0"
            >
              <ArrowUpDown className="liquid-search-icon h-3.5 w-3.5 text-[#94A3B8]" />
              <span className="liquid-hover-glow">
                {sortBy === 'recent' ? 'Recent' : sortBy === 'title' ? 'A–Z' : 'Unread'}
              </span>
            </motion.button>
          </div>
        </div>

        {/* Cover Grid */}
        {filteredItems.length === 0 ? (
          <div className="liquid-glass rounded-3xl px-6 py-14 text-center">
            <p className="text-base font-semibold text-[#F5F7FA]">
              {allItems.length === 0 ? 'Your library is empty' : 'No titles in this shelf'}
            </p>
            <p className="mx-auto mt-1.5 max-w-md text-sm text-[#94A3B8]">
              {activeFilter === 'downloaded'
                ? 'Download any chapter from a series page to read offline here.'
                : extensions.length === 0
                  ? 'Add an extension repository in Sources, install extensions, then add titles to your library.'
                  : 'Browse your installed sources in Discover to add titles and track your reading progress.'}
            </p>
            <div className="mt-5 flex flex-wrap items-center justify-center gap-2.5">
              {extensions.length === 0 && onNavigateSources ? (
                <motion.button
                  type="button"
                  whileTap={{scale: 0.97}}
                  onClick={onNavigateSources}
                  className="liquid-glass-accent inline-flex min-h-[44px] items-center gap-2 rounded-xl px-5 text-sm font-semibold text-white"
                >
                  <Layers className="h-4 w-4" />
                  <span>Open Sources</span>
                </motion.button>
              ) : (
                <motion.button
                  type="button"
                  whileTap={{scale: 0.97}}
                  onClick={onNavigateDiscover}
                  className="liquid-glass-accent inline-flex min-h-[44px] items-center gap-2 rounded-xl px-5 text-sm font-semibold text-white"
                >
                  <Compass className="h-4 w-4" />
                  <span>Open Discover</span>
                </motion.button>
              )}
              {onNavigateDownloads && Object.keys(offlineChapters).length > 0 && (
                <button
                  type="button"
                  onClick={onNavigateDownloads}
                  className="liquid-glass-subtle inline-flex min-h-[44px] items-center gap-2 rounded-xl px-4 text-sm font-medium text-[#F5F7FA] hover:text-white transition-colors"
                >
                  <HardDrive className="h-4 w-4 text-[#D4D4D8]" />
                  <span>Offline Downloads</span>
                </button>
              )}
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-x-4 gap-y-6 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-5">
            {filteredItems.map((item, idx) => {
              const unread = Math.max(0, item.totalChapters - item.readChapterIds.length);
              const isOffline = downloadedSeriesIds.has(item.seriesId);
              const progressPct =
                item.totalChapters > 0
                  ? Math.min(100, Math.round((item.readChapterIds.length / item.totalChapters) * 100))
                  : 0;

              return (
                <motion.button
                  key={item.seriesId}
                  type="button"
                  initial={{opacity: 0, y: 12, scale: 0.96}}
                  animate={{
                    opacity: 1,
                    y: 0,
                    scale: 1,
                    transition: {
                      type: 'spring',
                      stiffness: 400,
                      damping: 28,
                      delay: Math.min(idx * 0.018, 0.22),
                    },
                  }}
                  whileHover={{y: -5}}
                  whileTap={{scale: 0.965}}
                  transition={{type: 'spring', stiffness: 440, damping: 28}}
                  onClick={() => onSelectSeries(libraryItemToSeries(item))}
                  className="liquid-hover-group group flex flex-col text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/40 rounded-2xl"
                >
                  <div className="relative aspect-[3/4] w-full overflow-hidden rounded-2xl border border-white/12 bg-white/[0.03] shadow-[0_14px_30px_-12px_rgba(0,0,0,0.85)] group-hover:border-white/24 transition-colors">
                    <span aria-hidden="true" className="liquid-cover-sheen" />
                    <CoverImage
                      src={item.coverUrl}
                      alt={getDisplayTitle(item, settings.preferEnglishTitles)}
                      className="h-full w-full transition-transform duration-500 ease-out group-hover:scale-[1.045]"
                    />
                    <div className="pointer-events-none absolute inset-x-0 bottom-0 h-20 bg-gradient-to-t from-black/90 via-black/45 to-transparent" />

                    {/* Unread numeric counter (clean dark surface, tabular-nums) */}
                    {unread > 0 && (
                      <span className="absolute top-2.5 left-2.5 rounded-md bg-black/75 backdrop-blur-md border border-white/10 px-2 py-0.5 font-mono text-[11px] font-semibold text-[#E4E4E7] tabular-nums">
                        {unread} left
                      </span>
                    )}

                    {/* Subtle icon indicators for Favorite / Offline */}
                    <div className="absolute top-2.5 right-2.5 flex items-center gap-1">
                      {isOffline && (
                        <span
                          title="Downloaded offline"
                          className="flex h-6 w-6 items-center justify-center rounded-md bg-black/75 backdrop-blur-md border border-white/10 text-[#D4D4D8]"
                        >
                          <HardDrive className="h-3.5 w-3.5" />
                        </span>
                      )}
                      {item.isFavorite && (
                        <span
                          title="Favorite"
                          className="flex h-6 w-6 items-center justify-center rounded-md bg-black/75 backdrop-blur-md border border-white/10 text-white"
                        >
                          <Heart className="h-3.5 w-3.5 fill-current" />
                        </span>
                      )}
                    </div>

                    {/* Progress bar at bottom edge of cover */}
                    <div className="absolute inset-x-3 bottom-2.5">
                      <div className="h-1 w-full overflow-hidden rounded-full bg-white/15">
                        <div
                          className="liquid-prism-fill h-full rounded-full"
                          style={{width: `${progressPct}%`}}
                        />
                      </div>
                    </div>
                  </div>

                  <h3 className="liquid-hover-glow mt-2.5 line-clamp-1 text-sm font-semibold text-[#F4F4F5] transition-colors">
                    {getDisplayTitle(item, settings.preferEnglishTitles)}
                  </h3>
                  <p className="mt-0.5 line-clamp-1 text-xs text-[#A1A1AA]">
                    {item.author}
                    {item.lastChapterNumber ? ` · Ch. ${item.lastChapterNumber}` : ''}
                  </p>
                </motion.button>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
};
