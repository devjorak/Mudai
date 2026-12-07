import React, {useEffect, useMemo, useState} from 'react';
import {AnimatePresence, motion} from 'motion/react';
import {
  BarChart3,
  BookOpen,
  Calendar,
  Clock,
  Flame,
  ListChecks,
  Play,
  Search,
  Star,
  Trophy,
  X,
} from 'lucide-react';
import {CoverImage} from './CoverImage';
import {createMacAppMotion, MAC_BACKDROP_TRANSITION} from '../services/macMotion';
import {getDisplayTitle} from '../services/sourceRegistry';
import type {LibraryItem, ReadingLog, Series, ShelfType} from '../types/reader';

export type InsightsTab = 'leaderboard' | 'weekly' | 'readlist';

export interface LeaderboardEntry {
  seriesId: string;
  seriesTitle: string;
  displayTitle: string;
  format: 'manhwa' | 'manga';
  secondsSpent: number;
  chaptersRead: number;
  pagesRead: number;
  coverUrl: string;
  author: string;
  rating: number;
  lastChapterNumber: string;
  libraryItem: LibraryItem | null;
  rank: number;
  pct: number;
}

interface ReadingInsightsModalProps {
  open: boolean;
  initialTab: InsightsTab;
  initialDateKey?: string | null;
  initialShelfFilter?: 'all' | ShelfType;
  onClose: () => void;
  leaderboard: LeaderboardEntry[];
  readingLogs: ReadingLog[];
  library: Record<string, LibraryItem>;
  preferEnglishTitles: boolean;
  totalSeconds: number;
  totalChapters: number;
  totalPages: number;
  currentStreak: number;
  onSelectSeries: (series: Series) => void;
  onQuickResume: (item: LibraryItem) => void;
  onRateSeries?: (series: Series, rating: number) => void;
}

const SHELF_LABELS: Record<ShelfType, string> = {
  reading: 'Reading',
  completed: 'Completed',
  plan_to_read: 'Plan to Read',
  on_hold: 'On Hold',
};

function formatDuration(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  if (safe === 0) return '0 min';
  const totalMins = Math.floor(safe / 60);
  if (totalMins < 1) return '< 1 min';
  if (totalMins < 60) return `${totalMins} min`;

  const totalHours = Math.floor(totalMins / 60);
  const remMins = totalMins % 60;
  if (totalHours < 24) {
    const hrWord = totalHours === 1 ? 'hr' : 'hrs';
    return remMins > 0 ? `${totalHours} ${hrWord} ${remMins}m` : `${totalHours} ${hrWord}`;
  }
  const days = Math.floor(totalHours / 24);
  const remHours = totalHours % 24;
  return remHours > 0 ? `${days}d ${remHours}h` : `${days}d`;
}

function formatCompactDuration(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  if (safe === 0) return '0m';
  const mins = Math.floor(safe / 60);
  if (mins < 1) return '<1m';
  if (mins < 60) return `${mins}m`;
  const hrs = safe / 3600;
  return hrs >= 10 ? `${Math.round(hrs)}h` : `${hrs.toFixed(1)}h`;
}

function toDateKey(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(
    d.getDate(),
  ).padStart(2, '0')}`;
}

function buildDaySeries(dayCount: number): Array<{
  dateKey: string;
  shortLabel: string;
  fullLabel: string;
  dayNum: string;
}> {
  const result: Array<{
    dateKey: string;
    shortLabel: string;
    fullLabel: string;
    dayNum: string;
  }> = [];
  for (let offset = dayCount - 1; offset >= 0; offset--) {
    const d = new Date(Date.now() - offset * 86400_000);
    result.push({
      dateKey: toDateKey(d),
      shortLabel: d.toLocaleDateString(undefined, {weekday: 'short'}),
      fullLabel: d.toLocaleDateString(undefined, {
        weekday: 'short',
        month: 'short',
        day: 'numeric',
      }),
      dayNum: String(d.getDate()),
    });
  }
  return result;
}

function computeLongestStreak(readingLogs: ReadingLog[]): number {
  const activeDates = Array.from(
    new Set(
      readingLogs
        .filter((l) => l.secondsSpent > 0 || l.chaptersRead > 0 || l.pagesRead > 0)
        .map((l) => l.dateKey),
    ),
  ).sort();
  if (activeDates.length === 0) return 0;

  let best = 1;
  let current = 1;
  for (let i = 1; i < activeDates.length; i++) {
    const prev = new Date(`${activeDates[i - 1]}T00:00:00`).getTime();
    const next = new Date(`${activeDates[i]}T00:00:00`).getTime();
    const diffDays = Math.round((next - prev) / 86400_000);
    if (diffDays === 1) {
      current += 1;
      if (current > best) best = current;
    } else if (diffDays > 1) {
      current = 1;
    }
  }
  return best;
}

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
    synopsis: 'Saved in your personal Mudai reading list.',
    chapterCount: item.totalChapters,
    updatedAt: new Date(item.updatedAt).toISOString(),
  };
}

export const ReadingInsightsModal: React.FC<ReadingInsightsModalProps> = ({
  open,
  initialTab,
  initialDateKey,
  initialShelfFilter = 'all',
  onClose,
  leaderboard,
  readingLogs,
  library,
  preferEnglishTitles,
  totalSeconds,
  totalChapters,
  totalPages,
  currentStreak,
  onSelectSeries,
  onQuickResume,
  onRateSeries,
}) => {
  const [tab, setTab] = useState<InsightsTab>(initialTab);
  const [sortBy, setSortBy] = useState<'time' | 'chapters' | 'rating'>('time');
  const [formatFilter, setFormatFilter] = useState<'all' | 'manhwa' | 'manga'>('all');
  const [rangeDays, setRangeDays] = useState<7 | 14 | 30>(7);
  const [selectedDateKey, setSelectedDateKey] = useState<string>(() => toDateKey(new Date()));
  const [readListShelf, setReadListShelf] = useState<'all' | ShelfType>(initialShelfFilter);
  const [readListSort, setReadListSort] = useState<'recent' | 'rating' | 'hours' | 'title'>('recent');
  const [readListFormat, setReadListFormat] = useState<'all' | 'manhwa' | 'manga'>('all');
  const [readListQuery, setReadListQuery] = useState('');

  useEffect(() => {
    if (open) {
      setTab(initialTab);
      setReadListShelf(initialShelfFilter);
      setReadListQuery('');
      if (initialDateKey) {
        setSelectedDateKey(initialDateKey);
      } else {
        setSelectedDateKey(toDateKey(new Date()));
      }
    }
  }, [open, initialTab, initialDateKey, initialShelfFilter]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  const macMotion = useMemo(() => createMacAppMotion(0.92), [open]);

  // Filtered & sorted full leaderboard
  const sortedLeaderboard = useMemo(() => {
    const filtered =
      formatFilter === 'all'
        ? leaderboard
        : leaderboard.filter((row) => row.format === formatFilter);

    const sorted = [...filtered].sort((a, b) => {
      if (sortBy === 'chapters') return b.chaptersRead - a.chaptersRead || b.secondsSpent - a.secondsSpent;
      if (sortBy === 'rating') return b.rating - a.rating || b.secondsSpent - a.secondsSpent;
      return b.secondsSpent - a.secondsSpent;
    });

    const topMetric = Math.max(
      1,
      sortBy === 'chapters'
        ? sorted[0]?.chaptersRead ?? 1
        : sortBy === 'rating'
          ? 10
          : sorted[0]?.secondsSpent ?? 60,
    );

    const safeTotalSec = Math.max(1, totalSeconds);
    return sorted.map((row, idx) => {
      const value =
        sortBy === 'chapters'
          ? row.chaptersRead
          : sortBy === 'rating'
            ? row.rating
            : row.secondsSpent;
      return {
        ...row,
        displayRank: idx + 1,
        barPct: Math.max(6, Math.round((value / topMetric) * 100)),
        sharePct: totalSeconds > 0 ? Math.round((row.secondsSpent / safeTotalSec) * 100) : 0,
        secPerChapter:
          row.chaptersRead > 0 ? Math.round(row.secondsSpent / row.chaptersRead) : 0,
      };
    });
  }, [leaderboard, formatFilter, sortBy, totalSeconds]);

  // Seconds map by seriesId for Reading List
  const secondsBySeries = useMemo(() => {
    const map = new Map<string, number>();
    for (const log of readingLogs) {
      map.set(log.seriesId, (map.get(log.seriesId) ?? 0) + log.secondsSpent);
    }
    return map;
  }, [readingLogs]);

  // Full Reading List summary + filtered/sorted items
  const allLibraryItems = useMemo(() => Object.values(library), [library]);

  const readListSummary = useMemo(() => {
    let readingCount = 0;
    let completedCount = 0;
    let ratedSum = 0;
    let ratedCount = 0;
    for (const item of allLibraryItems) {
      if (item.shelf === 'reading') readingCount += 1;
      if (item.shelf === 'completed') completedCount += 1;
      if ((item.rating ?? 0) > 0) {
        ratedSum += item.rating;
        ratedCount += 1;
      }
    }
    return {
      total: allLibraryItems.length,
      readingCount,
      completedCount,
      avgScore: ratedCount > 0 ? (ratedSum / ratedCount).toFixed(1) : '—',
    };
  }, [allLibraryItems]);

  const filteredFullReadList = useMemo(() => {
    const q = readListQuery.trim().toLowerCase();
    const list = allLibraryItems.filter((item) => {
      if (readListShelf !== 'all' && item.shelf !== readListShelf) return false;
      if (readListFormat !== 'all' && item.format !== readListFormat) return false;
      if (q) {
        const display = getDisplayTitle(item, preferEnglishTitles).toLowerCase();
        const title = item.title.toLowerCase();
        const author = (item.author || '').toLowerCase();
        if (!display.includes(q) && !title.includes(q) && !author.includes(q)) return false;
      }
      return true;
    });

    return [...list].sort((a, b) => {
      if (readListSort === 'rating') {
        return (b.rating ?? 0) - (a.rating ?? 0) || b.updatedAt - a.updatedAt;
      }
      if (readListSort === 'hours') {
        return (
          (secondsBySeries.get(b.seriesId) ?? 0) - (secondsBySeries.get(a.seriesId) ?? 0) ||
          b.updatedAt - a.updatedAt
        );
      }
      if (readListSort === 'title') {
        return getDisplayTitle(a, preferEnglishTitles).localeCompare(
          getDisplayTitle(b, preferEnglishTitles),
        );
      }
      return b.updatedAt - a.updatedAt;
    });
  }, [
    allLibraryItems,
    readListShelf,
    readListFormat,
    readListQuery,
    readListSort,
    preferEnglishTitles,
    secondsBySeries,
  ]);

  // Aggregate logs per day
  const logsByDate = useMemo(() => {
    const map = new Map<
      string,
      {
        seconds: number;
        chapters: number;
        pages: number;
        titles: Map<
          string,
          {
            seriesId: string;
            displayTitle: string;
            format: 'manhwa' | 'manga';
            seconds: number;
            chapters: number;
            pages: number;
            coverUrl: string;
            libraryItem: LibraryItem | null;
          }
        >;
      }
    >();

    for (const log of readingLogs) {
      let bucket = map.get(log.dateKey);
      if (!bucket) {
        bucket = {seconds: 0, chapters: 0, pages: 0, titles: new Map()};
        map.set(log.dateKey, bucket);
      }
      bucket.seconds += log.secondsSpent;
      bucket.chapters += log.chaptersRead;
      bucket.pages += log.pagesRead;

      const lib = library[log.seriesId] ?? null;
      const existing = bucket.titles.get(log.seriesId);
      if (existing) {
        existing.seconds += log.secondsSpent;
        existing.chapters += log.chaptersRead;
        existing.pages += log.pagesRead;
      } else {
        bucket.titles.set(log.seriesId, {
          seriesId: log.seriesId,
          displayTitle: lib ? getDisplayTitle(lib, preferEnglishTitles) : log.seriesTitle,
          format: log.format,
          seconds: log.secondsSpent,
          chapters: log.chaptersRead,
          pages: log.pagesRead,
          coverUrl: lib?.coverUrl || '',
          libraryItem: lib,
        });
      }
    }
    return map;
  }, [readingLogs, library, preferEnglishTitles]);

  const weeklyAnalytics = useMemo(() => {
    const days = buildDaySeries(rangeDays);
    const items = days.map((d) => {
      const data = logsByDate.get(d.dateKey);
      const seconds = data?.seconds ?? 0;
      const chapters = data?.chapters ?? 0;
      const pages = data?.pages ?? 0;
      const titleList = data
        ? Array.from(data.titles.values()).sort((a, b) => b.seconds - a.seconds)
        : [];
      return {
        ...d,
        seconds,
        chapters,
        pages,
        titleList,
      };
    });

    // Previous period total for delta comparison
    let prevPeriodSeconds = 0;
    for (let offset = rangeDays; offset < rangeDays * 2; offset++) {
      const key = toDateKey(new Date(Date.now() - offset * 86400_000));
      prevPeriodSeconds += logsByDate.get(key)?.seconds ?? 0;
    }

    const periodSeconds = items.reduce((sum, i) => sum + i.seconds, 0);
    const periodChapters = items.reduce((sum, i) => sum + i.chapters, 0);
    const periodPages = items.reduce((sum, i) => sum + i.pages, 0);
    const activeDays = items.filter((i) => i.seconds > 0 || i.chapters > 0).length;
    const avgPerDaySeconds = Math.round(periodSeconds / rangeDays);
    const maxSec = Math.max(1800, ...items.map((i) => i.seconds));

    let peakDay = items[items.length - 1];
    for (const item of items) {
      if (item.seconds > peakDay.seconds) peakDay = item;
    }

    const deltaSeconds = periodSeconds - prevPeriodSeconds;

    // Format split across all reading logs
    let manhwaSec = 0;
    let mangaSec = 0;
    for (const log of readingLogs) {
      if (log.format === 'manhwa') manhwaSec += log.secondsSpent;
      else mangaSec += log.secondsSpent;
    }
    const formatTotal = Math.max(1, manhwaSec + mangaSec);
    const manhwaPct = Math.round((manhwaSec / formatTotal) * 100);
    const mangaPct = manhwaSec + mangaSec > 0 ? 100 - manhwaPct : 0;

    const longestStreak = Math.max(currentStreak, computeLongestStreak(readingLogs));
    const avgSecPerChapter = totalChapters > 0 ? Math.round(totalSeconds / totalChapters) : 0;
    const pagesPerHour =
      totalSeconds >= 300 ? Math.round((totalPages / totalSeconds) * 3600) : 0;

    return {
      items,
      maxSec,
      periodSeconds,
      periodChapters,
      periodPages,
      activeDays,
      avgPerDaySeconds,
      peakDay,
      prevPeriodSeconds,
      deltaSeconds,
      manhwaSec,
      mangaSec,
      manhwaPct,
      mangaPct,
      longestStreak,
      avgSecPerChapter,
      pagesPerHour,
    };
  }, [rangeDays, logsByDate, readingLogs, currentStreak, totalChapters, totalSeconds, totalPages]);

  const activeDayDetail = useMemo(() => {
    return (
      weeklyAnalytics.items.find((d) => d.dateKey === selectedDateKey) ??
      [...weeklyAnalytics.items].reverse().find((d) => d.seconds > 0) ??
      weeklyAnalytics.items[weeklyAnalytics.items.length - 1]
    );
  }, [weeklyAnalytics.items, selectedDateKey]);

  const recentActiveDays = useMemo(() => {
    return [...weeklyAnalytics.items]
      .reverse()
      .filter((d) => d.seconds > 0 || d.chapters > 0 || d.pages > 0);
  }, [weeklyAnalytics.items]);

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{opacity: 0}}
          animate={{opacity: 1}}
          exit={{opacity: 0}}
          transition={MAC_BACKDROP_TRANSITION}
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/82 p-0 sm:p-4"
          onClick={onClose}
        >
          <motion.div
            {...macMotion}
            onClick={(e) => e.stopPropagation()}
            className="liquid-glass-modal w-full max-w-2xl max-h-[90dvh] flex flex-col rounded-t-[28px] sm:rounded-[28px] overflow-hidden will-change-transform"
          >
            {/* Header */}
            <div className="shrink-0 flex items-start justify-between gap-3 px-5 sm:px-6 pt-5 pb-4 border-b border-white/10">
              <div className="min-w-0">
                <h2 className="text-lg font-bold tracking-tight text-[#F5F7FA] flex items-center gap-2">
                  {tab === 'leaderboard' ? (
                    <Trophy className="h-5 w-5 text-[#F4F4F5]" />
                  ) : tab === 'weekly' ? (
                    <BarChart3 className="h-5 w-5 text-[#F4F4F5]" />
                  ) : (
                    <ListChecks className="h-5 w-5 text-[#F4F4F5]" />
                  )}
                  <span className="truncate">
                    {tab === 'leaderboard'
                      ? 'Reading Time Leaderboard'
                      : tab === 'weekly'
                        ? 'Weekly Reading Hours'
                        : 'My Reading List'}
                  </span>
                </h2>
                <p className="mt-0.5 text-xs text-[#A1A1AA]">
                  {tab === 'leaderboard'
                    ? 'Complete breakdown of every series ranked by your personal reading time.'
                    : tab === 'weekly'
                      ? 'Daily hours, streaks, pace, and per-day title history.'
                      : 'Search, filter, rate, and jump straight into any saved title.'}
                </p>
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close"
                className="flex min-h-[44px] min-w-[44px] -mr-2 -mt-1 items-center justify-center rounded-xl text-[#A1A1AA] hover:text-white transition-colors shrink-0"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {/* Segmented Tab Switcher */}
            <div className="shrink-0 px-5 sm:px-6 pt-3.5 pb-2">
              <div
                role="tablist"
                aria-label="Reading insights views"
                className="liquid-segment-track grid grid-cols-3 gap-1 rounded-2xl p-1"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={tab === 'leaderboard'}
                  onClick={() => setTab('leaderboard')}
                  className={`min-h-[40px] rounded-xl px-2 text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap ${
                    tab === 'leaderboard'
                      ? 'bg-white/[0.14] text-white'
                      : 'text-[#A1A1AA] hover:text-white'
                  }`}
                >
                  <Trophy className="h-3.5 w-3.5 shrink-0" />
                  <span className="truncate">Leaderboard</span>
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={tab === 'weekly'}
                  onClick={() => setTab('weekly')}
                  className={`min-h-[40px] rounded-xl px-2 text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap ${
                    tab === 'weekly'
                      ? 'bg-white/[0.14] text-white'
                      : 'text-[#A1A1AA] hover:text-white'
                  }`}
                >
                  <BarChart3 className="h-3.5 w-3.5 shrink-0" />
                  <span className="truncate">Weekly</span>
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={tab === 'readlist'}
                  onClick={() => setTab('readlist')}
                  className={`min-h-[40px] min-w-0 rounded-xl px-2 text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap ${
                    tab === 'readlist'
                      ? 'bg-white/[0.14] text-white'
                      : 'text-[#A1A1AA] hover:text-white'
                  }`}
                >
                  <ListChecks className="h-3.5 w-3.5 shrink-0" />
                  <span className="truncate">Read List</span>
                  {allLibraryItems.length > 0 && (
                    <span className="hidden sm:inline font-mono text-[11px] opacity-75 tabular-nums">
                      {allLibraryItems.length}
                    </span>
                  )}
                </button>
              </div>
            </div>

            {/* Scrollable Content */}
            <div className="flex-1 overflow-y-auto px-5 sm:px-6 pb-6 pt-2 space-y-5">
              {tab === 'leaderboard' ? (
                <>
                  {/* Clean 4-Metric Summary Strip */}
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 border-b border-white/8 pb-4">
                    <div>
                      <p className="text-[11px] text-[#A1A1AA]">Total Reading</p>
                      <p className="mt-1 font-mono text-base sm:text-lg font-semibold text-white tabular-nums">
                        {formatDuration(totalSeconds)}
                      </p>
                    </div>
                    <div>
                      <p className="text-[11px] text-[#A1A1AA]">Titles Tracked</p>
                      <p className="mt-1 font-mono text-base sm:text-lg font-semibold text-white tabular-nums">
                        {leaderboard.length}
                      </p>
                    </div>
                    <div>
                      <p className="text-[11px] text-[#A1A1AA]">Chapters Read</p>
                      <p className="mt-1 font-mono text-base sm:text-lg font-semibold text-white tabular-nums">
                        {totalChapters.toLocaleString()}
                      </p>
                    </div>
                    <div>
                      <p className="text-[11px] text-[#A1A1AA]">Pages Read</p>
                      <p className="mt-1 font-mono text-base sm:text-lg font-semibold text-white tabular-nums">
                        {totalPages.toLocaleString()}
                      </p>
                    </div>
                  </div>

                  {/* Interactive Sort & Format Controls */}
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="inline-flex items-center gap-1 rounded-xl bg-white/[0.04] p-1 border border-white/8">
                      {(
                        [
                          ['time', 'Most Time'],
                          ['chapters', 'Chapters'],
                          ['rating', 'Top Rated'],
                        ] as const
                      ).map(([val, label]) => (
                        <button
                          key={val}
                          type="button"
                          onClick={() => setSortBy(val)}
                          className={`inline-flex min-h-[34px] items-center justify-center rounded-lg px-2.5 text-xs font-medium transition-colors whitespace-nowrap ${
                            sortBy === val
                              ? 'bg-white text-black font-semibold'
                              : 'text-[#A1A1AA] hover:text-white'
                          }`}
                        >
                          {label}
                        </button>
                      ))}
                    </div>

                    <div className="inline-flex items-center gap-1 rounded-xl bg-white/[0.04] p-1 border border-white/8">
                      {(
                        [
                          ['all', 'All'],
                          ['manhwa', 'Manhwa'],
                          ['manga', 'Manga'],
                        ] as const
                      ).map(([val, label]) => (
                        <button
                          key={val}
                          type="button"
                          onClick={() => setFormatFilter(val)}
                          className={`min-h-[34px] rounded-lg px-2.5 text-xs font-medium transition-colors whitespace-nowrap ${
                            formatFilter === val
                              ? 'bg-white/[0.16] text-white font-semibold'
                              : 'text-[#A1A1AA] hover:text-white'
                          }`}
                        >
                          {label}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Full Ranked Leaderboard List */}
                  {sortedLeaderboard.length === 0 ? (
                    <div className="py-10 text-center space-y-2">
                      <BookOpen className="mx-auto h-6 w-6 text-[#71717A]" />
                      <p className="text-sm font-medium text-[#D4D4D8]">
                        No reading history matches this filter yet.
                      </p>
                      <p className="text-xs text-[#71717A]">
                        Open any chapter to start building your reading leaderboard.
                      </p>
                    </div>
                  ) : (
                    <div className="divide-y divide-white/8">
                      {sortedLeaderboard.map((row) => (
                        <div
                          key={row.seriesId}
                          className="flex items-center gap-3.5 py-3.5 first:pt-1"
                        >
                          <span
                            className={`w-7 shrink-0 text-center font-mono text-sm font-bold tabular-nums ${
                              row.displayRank === 1
                                ? 'text-white'
                                : row.displayRank === 2
                                  ? 'text-[#D4D4D8]'
                                  : row.displayRank === 3
                                    ? 'text-[#A1A1AA]'
                                    : 'text-[#71717A]'
                            }`}
                          >
                            {String(row.displayRank).padStart(2, '0')}
                          </span>

                          <button
                            type="button"
                            onClick={() => {
                              if (row.libraryItem) {
                                onClose();
                                onSelectSeries(libraryItemToSeries(row.libraryItem));
                              }
                            }}
                            className="h-16 w-12 shrink-0 overflow-hidden rounded-xl border border-white/10 bg-[#0A0A0C]"
                          >
                            <CoverImage
                              src={row.coverUrl}
                              alt={row.displayTitle}
                              className="h-full w-full"
                            />
                          </button>

                          <div className="min-w-0 flex-1">
                            <div className="flex items-baseline justify-between gap-2">
                              <button
                                type="button"
                                onClick={() => {
                                  if (row.libraryItem) {
                                    onClose();
                                    onSelectSeries(libraryItemToSeries(row.libraryItem));
                                  }
                                }}
                                className="truncate text-left text-sm font-semibold text-[#F4F4F5] hover:text-white transition-colors"
                              >
                                {row.displayTitle}
                              </button>
                              <span className="shrink-0 font-mono text-xs sm:text-sm font-semibold text-white tabular-nums">
                                {formatDuration(row.secondsSpent)}
                              </span>
                            </div>

                            <p className="mt-0.5 text-xs text-[#A1A1AA] truncate font-mono tabular-nums">
                              {row.format === 'manhwa' ? 'Manhwa' : 'Manga'} · {row.chaptersRead} ch ·{' '}
                              {row.pagesRead}p
                              {row.secPerChapter > 0
                                ? ` · ~${formatCompactDuration(row.secPerChapter)}/ch`
                                : ''}
                              {row.sharePct > 0 ? ` · ${row.sharePct}% of total` : ''}
                              {row.rating > 0 ? ` · ★ ${row.rating}/10` : ''}
                            </p>

                            {row.author && (
                              <p className="mt-0.5 text-[11px] text-[#71717A] truncate">
                                {row.author}
                                {row.lastChapterNumber ? ` · Last read Ch. ${row.lastChapterNumber}` : ''}
                              </p>
                            )}

                            <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-white/8">
                              <div
                                className="liquid-prism-fill h-full rounded-full"
                                style={{width: `${row.barPct}%`}}
                              />
                            </div>
                          </div>

                          {row.libraryItem && (
                            <button
                              type="button"
                              onClick={() => {
                                onClose();
                                onQuickResume(row.libraryItem!);
                              }}
                              aria-label={`Continue reading ${row.displayTitle}`}
                              className="liquid-glass-subtle flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-xl text-[#E4E4E7] hover:bg-white hover:text-black transition-colors"
                            >
                              <Play className="h-4 w-4 fill-current" />
                            </button>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </>
              ) : tab === 'weekly' ? (
                <>
                  {/* Timeframe Selector */}
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-xs text-[#A1A1AA]">
                      Tap any bar to inspect titles read that day
                    </p>
                    <div className="inline-flex items-center gap-1 rounded-xl bg-white/[0.04] p-1 border border-white/8 shrink-0">
                      {([7, 14, 30] as const).map((days) => (
                        <button
                          key={days}
                          type="button"
                          onClick={() => setRangeDays(days)}
                          className={`min-h-[34px] rounded-lg px-2.5 font-mono text-xs font-medium transition-colors whitespace-nowrap ${
                            rangeDays === days
                              ? 'bg-white text-black font-semibold'
                              : 'text-[#A1A1AA] hover:text-white'
                          }`}
                        >
                          {days}d
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* 4-Metric Weekly Summary Strip */}
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 border-b border-white/8 pb-4">
                    <div>
                      <p className="text-[11px] text-[#A1A1AA]">Last {rangeDays} Days</p>
                      <p className="mt-1 font-mono text-base sm:text-lg font-semibold text-white tabular-nums">
                        {formatDuration(weeklyAnalytics.periodSeconds)}
                      </p>
                      <p className="mt-0.5 font-mono text-[10px] text-[#71717A] tabular-nums">
                        {weeklyAnalytics.prevPeriodSeconds === 0 && weeklyAnalytics.periodSeconds === 0
                          ? 'No logs yet'
                          : weeklyAnalytics.deltaSeconds > 0
                            ? `+${formatCompactDuration(weeklyAnalytics.deltaSeconds)} vs prev ${rangeDays}d`
                            : weeklyAnalytics.deltaSeconds < 0
                              ? `-${formatCompactDuration(Math.abs(weeklyAnalytics.deltaSeconds))} vs prev ${rangeDays}d`
                              : `Same as prev ${rangeDays}d`}
                      </p>
                    </div>
                    <div>
                      <p className="text-[11px] text-[#A1A1AA]">Daily Average</p>
                      <p className="mt-1 font-mono text-base sm:text-lg font-semibold text-white tabular-nums">
                        {formatDuration(weeklyAnalytics.avgPerDaySeconds)}
                      </p>
                      <p className="mt-0.5 font-mono text-[10px] text-[#71717A] tabular-nums">
                        {weeklyAnalytics.periodChapters} ch · {weeklyAnalytics.periodPages} pages
                      </p>
                    </div>
                    <div>
                      <p className="text-[11px] text-[#A1A1AA]">Peak Day</p>
                      <p className="mt-1 font-mono text-base sm:text-lg font-semibold text-white tabular-nums">
                        {weeklyAnalytics.peakDay.seconds > 0
                          ? formatDuration(weeklyAnalytics.peakDay.seconds)
                          : '—'}
                      </p>
                      <p className="mt-0.5 text-[10px] text-[#71717A] truncate">
                        {weeklyAnalytics.peakDay.seconds > 0
                          ? weeklyAnalytics.peakDay.fullLabel
                          : 'Start reading to track'}
                      </p>
                    </div>
                    <div>
                      <p className="text-[11px] text-[#A1A1AA]">Active &amp; Streak</p>
                      <p className="mt-1 font-mono text-base sm:text-lg font-semibold text-white tabular-nums">
                        {weeklyAnalytics.activeDays}/{rangeDays}d
                      </p>
                      <p className="mt-0.5 font-mono text-[10px] text-[#71717A] tabular-nums inline-flex items-center gap-1">
                        <Flame className="h-3 w-3 text-amber-400" />
                        <span>
                          {currentStreak}d now · {weeklyAnalytics.longestStreak}d best
                        </span>
                      </p>
                    </div>
                  </div>

                  {/* Interactive Daily Bar Chart */}
                  <div className="space-y-2">
                    <div
                      className={`grid items-end h-44 pt-5 ${
                        rangeDays === 7
                          ? 'grid-cols-7 gap-2.5'
                          : rangeDays === 14
                            ? 'grid-cols-14 gap-1.5'
                            : 'grid-cols-15 sm:grid-cols-30 gap-1'
                      }`}
                      style={
                        rangeDays === 14
                          ? {gridTemplateColumns: 'repeat(14, minmax(0, 1fr))'}
                          : rangeDays === 30
                            ? {gridTemplateColumns: 'repeat(30, minmax(0, 1fr))'}
                            : undefined
                      }
                    >
                      {weeklyAnalytics.items.map((bar, idx) => {
                        const heightPct =
                          bar.seconds > 0
                            ? Math.max(10, Math.round((bar.seconds / weeklyAnalytics.maxSec) * 100))
                            : 5;
                        const isSelected = activeDayDetail?.dateKey === bar.dateKey;
                        const showTopLabel = rangeDays === 7 && bar.seconds > 0;
                        const showBottomLabel =
                          rangeDays === 7 ||
                          (rangeDays === 14 && idx % 2 === 0) ||
                          (rangeDays === 30 && (idx === 0 || idx === 14 || idx === 29));
                        return (
                          <button
                            key={bar.dateKey}
                            type="button"
                            onClick={() => setSelectedDateKey(bar.dateKey)}
                            aria-label={`${bar.fullLabel}: ${formatDuration(bar.seconds)}`}
                            className="group flex h-full flex-col items-center justify-end gap-1.5 focus-visible:outline-none"
                          >
                            {showTopLabel && (
                              <span
                                className={`font-mono text-[10px] tabular-nums ${
                                  isSelected ? 'text-white font-semibold' : 'text-[#A1A1AA]'
                                }`}
                              >
                                {formatCompactDuration(bar.seconds)}
                              </span>
                            )}
                            <div className="w-full flex-1 flex items-end">
                              <div
                                className={`w-full rounded-t-md transition-opacity ${
                                  bar.seconds > 0
                                    ? isSelected
                                      ? 'bg-white shadow-[0_0_14px_rgba(255,255,255,0.45)]'
                                      : 'liquid-prism-fill-vertical opacity-80 group-hover:opacity-100'
                                    : isSelected
                                      ? 'bg-white/25'
                                      : 'bg-white/8 group-hover:bg-white/15'
                                }`}
                                style={{height: `${heightPct}%`}}
                              />
                            </div>
                            <span
                              className={`font-mono text-[10px] leading-none whitespace-nowrap ${
                                isSelected ? 'text-white font-semibold' : 'text-[#71717A]'
                              }`}
                            >
                              {showBottomLabel
                                ? rangeDays === 7
                                  ? bar.shortLabel
                                  : bar.dayNum
                                : '\u00A0'}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Selected Day Breakdown */}
                  {activeDayDetail && (
                    <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-4 space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <Calendar className="h-4 w-4 text-[#D4D4D8]" />
                          <span className="text-sm font-semibold text-white">
                            {activeDayDetail.fullLabel}
                          </span>
                        </div>
                        <span className="font-mono text-xs text-[#D4D4D8] tabular-nums">
                          {formatDuration(activeDayDetail.seconds)} · {activeDayDetail.chapters} ch ·{' '}
                          {activeDayDetail.pages} pages
                        </span>
                      </div>

                      {activeDayDetail.titleList.length === 0 ? (
                        <p className="text-xs text-[#71717A]">
                          No reading logged on this day.
                        </p>
                      ) : (
                        <div className="divide-y divide-white/8">
                          {activeDayDetail.titleList.map((entry) => (
                            <div
                              key={entry.seriesId}
                              className="flex items-center justify-between gap-3 py-2 first:pt-0 last:pb-0"
                            >
                              <div className="flex items-center gap-2.5 min-w-0">
                                <div className="h-10 w-7 shrink-0 overflow-hidden rounded-md border border-white/10 bg-[#0A0A0C]">
                                  <CoverImage
                                    src={entry.coverUrl}
                                    alt={entry.displayTitle}
                                    className="h-full w-full"
                                  />
                                </div>
                                <div className="min-w-0">
                                  <p className="truncate text-xs font-semibold text-[#F4F4F5]">
                                    {entry.displayTitle}
                                  </p>
                                  <p className="font-mono text-[11px] text-[#A1A1AA] tabular-nums">
                                    {entry.chapters} ch · {entry.pages} pages
                                  </p>
                                </div>
                              </div>
                              <span className="shrink-0 font-mono text-xs font-semibold text-white tabular-nums">
                                {formatDuration(entry.seconds)}
                              </span>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  )}

                  {/* Reading Pace & Format Split */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 border-t border-white/8 pt-4">
                    <div className="space-y-2">
                      <p className="text-xs font-semibold text-[#F4F4F5] flex items-center gap-1.5">
                        <Clock className="h-3.5 w-3.5 text-[#A1A1AA]" />
                        <span>Reading Pace</span>
                      </p>
                      <div className="space-y-1.5 text-xs text-[#A1A1AA] font-mono tabular-nums">
                        <div className="flex items-center justify-between">
                          <span>Avg time per chapter</span>
                          <span className="text-[#F4F4F5]">
                            {weeklyAnalytics.avgSecPerChapter > 0
                              ? formatDuration(weeklyAnalytics.avgSecPerChapter)
                              : '—'}
                          </span>
                        </div>
                        <div className="flex items-center justify-between">
                          <span>Reading speed</span>
                          <span className="text-[#F4F4F5]">
                            {weeklyAnalytics.pagesPerHour > 0
                              ? `${weeklyAnalytics.pagesPerHour} pages/hr`
                              : '—'}
                          </span>
                        </div>
                        <div className="flex items-center justify-between">
                          <span>Lifetime logged</span>
                          <span className="text-[#F4F4F5]">{formatDuration(totalSeconds)}</span>
                        </div>
                      </div>
                    </div>

                    <div className="space-y-2">
                      <p className="text-xs font-semibold text-[#F4F4F5]">Format Split</p>
                      <div className="flex items-center justify-between font-mono text-xs tabular-nums">
                        <span className="text-[#F4F4F5]">
                          Manhwa {weeklyAnalytics.manhwaPct}%
                        </span>
                        <span className="text-[#A1A1AA]">
                          Manga {weeklyAnalytics.mangaPct}%
                        </span>
                      </div>
                      <div className="h-2 w-full overflow-hidden rounded-full bg-white/10 flex">
                        <div
                          className="h-full bg-white/85"
                          style={{width: `${weeklyAnalytics.manhwaPct}%`}}
                        />
                        <div
                          className="h-full bg-indigo-300/60"
                          style={{width: `${weeklyAnalytics.mangaPct}%`}}
                        />
                      </div>
                      <p className="font-mono text-[11px] text-[#71717A] tabular-nums">
                        {formatDuration(weeklyAnalytics.manhwaSec)} manhwa ·{' '}
                        {formatDuration(weeklyAnalytics.mangaSec)} manga
                      </p>
                    </div>
                  </div>

                  {/* Active Days Log */}
                  {recentActiveDays.length > 0 && (
                    <div className="space-y-2 border-t border-white/8 pt-4">
                      <p className="text-xs font-semibold text-[#F4F4F5]">
                        Active Days in Last {rangeDays} Days
                      </p>
                      <div className="divide-y divide-white/8">
                        {recentActiveDays.map((day) => {
                          const isSelected = activeDayDetail?.dateKey === day.dateKey;
                          const topTitle = day.titleList[0]?.displayTitle;
                          return (
                            <button
                              key={day.dateKey}
                              type="button"
                              onClick={() => setSelectedDateKey(day.dateKey)}
                              className={`w-full flex items-center justify-between gap-3 py-2.5 px-2 rounded-xl text-left transition-colors ${
                                isSelected ? 'bg-white/[0.06]' : 'hover:bg-white/[0.03]'
                              }`}
                            >
                              <div className="min-w-0">
                                <p className="text-xs font-semibold text-[#F4F4F5]">
                                  {day.fullLabel}
                                </p>
                                <p className="text-[11px] text-[#A1A1AA] truncate">
                                  {topTitle
                                    ? `${topTitle}${day.titleList.length > 1 ? ` +${day.titleList.length - 1} more` : ''}`
                                    : `${day.chapters} ch · ${day.pages} pages`}
                                </p>
                              </div>
                              <div className="text-right shrink-0 font-mono tabular-nums">
                                <p className="text-xs font-semibold text-white">
                                  {formatDuration(day.seconds)}
                                </p>
                                <p className="text-[10px] text-[#71717A]">
                                  {day.chapters} ch · {day.pages}p
                                </p>
                              </div>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </>
              ) : (
                <>
                  {/* Full Reading List Summary Strip */}
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 border-b border-white/8 pb-4">
                    <div>
                      <p className="text-[11px] text-[#A1A1AA]">Saved Titles</p>
                      <p className="mt-1 font-mono text-base sm:text-lg font-semibold text-white tabular-nums">
                        {readListSummary.total}
                      </p>
                    </div>
                    <div>
                      <p className="text-[11px] text-[#A1A1AA]">Reading</p>
                      <p className="mt-1 font-mono text-base sm:text-lg font-semibold text-white tabular-nums">
                        {readListSummary.readingCount}
                      </p>
                    </div>
                    <div>
                      <p className="text-[11px] text-[#A1A1AA]">Completed</p>
                      <p className="mt-1 font-mono text-base sm:text-lg font-semibold text-white tabular-nums">
                        {readListSummary.completedCount}
                      </p>
                    </div>
                    <div>
                      <p className="text-[11px] text-[#A1A1AA]">Average Score</p>
                      <p className="mt-1 font-mono text-base sm:text-lg font-semibold text-white tabular-nums">
                        {readListSummary.avgScore === '—' ? '—' : `${readListSummary.avgScore}/10`}
                      </p>
                    </div>
                  </div>

                  {/* Search + Shelf Filter + Sort & Format */}
                  <div className="space-y-2.5">
                    <div className="relative">
                      <Search className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-[#71717A]" />
                      <input
                        type="search"
                        value={readListQuery}
                        onChange={(e) => setReadListQuery(e.target.value)}
                        placeholder="Search your reading list by title or author..."
                        aria-label="Search reading list"
                        className="w-full min-h-[42px] rounded-xl border border-white/10 bg-white/[0.04] pl-10 pr-4 text-xs text-white placeholder:text-[#71717A] focus:border-white/25 focus:outline-none"
                      />
                    </div>

                    <div className="flex items-center gap-1 overflow-x-auto no-scrollbar rounded-xl bg-white/[0.04] p-1 border border-white/8">
                      {(
                        [
                          ['all', 'All'],
                          ['reading', 'Reading'],
                          ['completed', 'Completed'],
                          ['plan_to_read', 'Plan'],
                          ['on_hold', 'On Hold'],
                        ] as const
                      ).map(([val, label]) => (
                        <button
                          key={val}
                          type="button"
                          onClick={() => setReadListShelf(val)}
                          className={`min-h-[34px] flex-1 rounded-lg px-2.5 text-xs font-medium transition-colors whitespace-nowrap ${
                            readListShelf === val
                              ? 'bg-white text-black font-semibold'
                              : 'text-[#A1A1AA] hover:text-white'
                          }`}
                        >
                          {label}
                        </button>
                      ))}
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="inline-flex items-center gap-1 rounded-xl bg-white/[0.04] p-1 border border-white/8">
                        {(
                          [
                            ['recent', 'Recent'],
                            ['rating', 'Top Rated'],
                            ['hours', 'Most Time'],
                            ['title', 'A–Z'],
                          ] as const
                        ).map(([val, label]) => (
                          <button
                            key={val}
                            type="button"
                            onClick={() => setReadListSort(val)}
                            className={`min-h-[32px] rounded-lg px-2.5 text-xs font-medium transition-colors whitespace-nowrap ${
                              readListSort === val
                                ? 'bg-white/[0.16] text-white font-semibold'
                                : 'text-[#A1A1AA] hover:text-white'
                            }`}
                          >
                            {label}
                          </button>
                        ))}
                      </div>

                      <div className="inline-flex items-center gap-1 rounded-xl bg-white/[0.04] p-1 border border-white/8">
                        {(
                          [
                            ['all', 'All'],
                            ['manhwa', 'Manhwa'],
                            ['manga', 'Manga'],
                          ] as const
                        ).map(([val, label]) => (
                          <button
                            key={val}
                            type="button"
                            onClick={() => setReadListFormat(val)}
                            className={`min-h-[32px] rounded-lg px-2.5 text-xs font-medium transition-colors whitespace-nowrap ${
                              readListFormat === val
                                ? 'bg-white/[0.16] text-white font-semibold'
                                : 'text-[#A1A1AA] hover:text-white'
                            }`}
                          >
                            {label}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>

                  {/* Complete Reading List */}
                  {filteredFullReadList.length === 0 ? (
                    <div className="py-10 text-center space-y-2">
                      <BookOpen className="mx-auto h-7 w-7 text-[#71717A]" />
                      <p className="text-sm font-medium text-[#E4E4E7]">No matching titles</p>
                      <p className="text-xs text-[#71717A]">
                        {readListQuery
                          ? 'Try a different search term or clear your filter.'
                          : 'Add series to your library to track your reading list here.'}
                      </p>
                    </div>
                  ) : (
                    <div className="divide-y divide-white/8">
                      {filteredFullReadList.map((item) => {
                        const hrs = secondsBySeries.get(item.seriesId) ?? 0;
                        const seriesObj = libraryItemToSeries(item);
                        const displayTitle = getDisplayTitle(item, preferEnglishTitles);
                        const readCount = item.readChapterIds?.length ?? 0;
                        const progressPct =
                          item.totalChapters > 0
                            ? Math.min(100, Math.round((readCount / item.totalChapters) * 100))
                            : 0;

                        return (
                          <div
                            key={item.seriesId}
                            className="flex items-center gap-3 py-3.5 first:pt-1"
                          >
                            <button
                              type="button"
                              onClick={() => {
                                onClose();
                                onSelectSeries(seriesObj);
                              }}
                              className="h-16 w-12 shrink-0 overflow-hidden rounded-xl border border-white/10 bg-[#0A0A0C]"
                            >
                              <CoverImage
                                src={item.coverUrl}
                                alt={displayTitle}
                                className="h-full w-full"
                              />
                            </button>

                            <div className="min-w-0 flex-1">
                              <button
                                type="button"
                                onClick={() => {
                                  onClose();
                                  onSelectSeries(seriesObj);
                                }}
                                className="truncate block max-w-full text-left text-sm font-semibold text-[#F4F4F5] hover:text-white transition-colors"
                              >
                                {displayTitle}
                              </button>
                              <p className="mt-0.5 truncate text-xs text-[#A1A1AA] font-mono tabular-nums">
                                {SHELF_LABELS[item.shelf]} ·{' '}
                                {item.format === 'manhwa' ? 'Manhwa' : 'Manga'} ·{' '}
                                {item.lastChapterNumber
                                  ? `Ch. ${item.lastChapterNumber}`
                                  : 'Not started'}
                                {item.totalChapters > 0 ? `/${item.totalChapters}` : ''}
                                {hrs > 0 ? ` · ${formatDuration(hrs)}` : ''}
                              </p>
                              {item.totalChapters > 0 && (
                                <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-white/8">
                                  <div
                                    className="liquid-prism-fill h-full rounded-full"
                                    style={{width: `${Math.max(progressPct, readCount > 0 ? 4 : 0)}%`}}
                                  />
                                </div>
                              )}
                            </div>

                            <div className="flex items-center gap-1.5 shrink-0">
                              {onRateSeries && (
                                <label className="liquid-glass-subtle inline-flex min-h-[36px] items-center justify-center gap-1 rounded-lg px-2.5 text-xs cursor-pointer">
                                  <Star
                                    className={`h-3.5 w-3.5 shrink-0 ${
                                      (item.rating ?? 0) > 0
                                        ? 'text-white fill-white'
                                        : 'text-[#71717A]'
                                    }`}
                                  />
                                  <select
                                    aria-label={`Score for ${displayTitle}`}
                                    value={item.rating ?? 0}
                                    onChange={(e) =>
                                      void onRateSeries(seriesObj, Number(e.target.value))
                                    }
                                    className="appearance-none bg-transparent min-w-[1.25rem] text-center font-mono text-xs text-[#F5F7FA] focus:outline-none cursor-pointer"
                                  >
                                    <option value={0} className="bg-[#0B0D12]">—</option>
                                    {[10, 9, 8, 7, 6, 5, 4, 3, 2, 1].map((n) => (
                                      <option key={n} value={n} className="bg-[#0B0D12]">
                                        {n}
                                      </option>
                                    ))}
                                  </select>
                                </label>
                              )}

                              <button
                                type="button"
                                onClick={() => {
                                  onClose();
                                  onQuickResume(item);
                                }}
                                aria-label={`Read ${displayTitle}`}
                                className="liquid-glass-accent inline-flex min-h-[36px] items-center justify-center gap-1 rounded-lg px-3 text-xs font-semibold text-white transition-all active:scale-[0.98] whitespace-nowrap"
                              >
                                <Play className="h-3 w-3 shrink-0 fill-current" />
                                <span>Read</span>
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </>
              )}
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
