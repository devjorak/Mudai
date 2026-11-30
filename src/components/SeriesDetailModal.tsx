import React, {useEffect, useMemo, useRef, useState} from 'react';
import {AnimatePresence, motion} from 'motion/react';
import {
  ArrowDownToLine,
  ArrowDownUp,
  Bell,
  BellOff,
  Bookmark,
  BookmarkCheck,
  Check,
  Download,
  EyeOff,
  Filter,
  Heart,
  Languages,
  Play,
  Search,
  Star,
  Trash2,
  X,
} from 'lucide-react';
import {useApp} from '../context/AppContext';
import {createMacAppMotion, MAC_BACKDROP_TRANSITION} from '../services/macMotion';
import {formatBytes} from '../services/offlineStore';
import {
  dedupeChaptersForReader,
  getDisplayTitle,
  getSecondaryTitle,
  resolveAdapter,
} from '../services/sourceRegistry';
import type {Chapter, Series, ShelfType} from '../types/reader';
import {CoverImage} from './CoverImage';

interface SeriesDetailModalProps {
  series: Series;
  onClose: () => void;
  onOpenReader: (series: Series, chapters: Chapter[], chapterId: string, initialPage?: number) => void;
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
    toggleFavorite,
    toggleSeriesAlerts,
    setSeriesShelf,
    setSeriesRating,
    downloadChapter,
    removeDownloadedChapter,
  } = useApp();

  const [chapters, setChapters] = useState<Chapter[]>([]);
  const [loadingChapters, setLoadingChapters] = useState(true);
  const [chapterError, setChapterError] = useState<string | null>(null);
  const [sortDesc, setSortDesc] = useState(true);
  const [chapterQuery, setChapterQuery] = useState('');
  const [downloadingAll, setDownloadingAll] = useState(false);

  // Scanlator filtering controls
  const [selectedScanlator, setSelectedScanlator] = useState<string | null>(null);
  const [showBlockedHere, setShowBlockedHere] = useState(false);
  const [showScanlatorManager, setShowScanlatorManager] = useState(false);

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

  const sortedChapters = useMemo(() => {
    const q = chapterQuery.trim().toLowerCase();
    const filtered = q
      ? visibleChaptersByScanlator.filter(
          (c) =>
            c.number.toLowerCase().includes(q) ||
            c.title.toLowerCase().includes(q) ||
            (c.scanlator?.toLowerCase().includes(q) ?? false),
        )
      : [...visibleChaptersByScanlator];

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
  }, [visibleChaptersByScanlator, sortDesc, chapterQuery, preferredSet]);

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

  const downloadedCount = useMemo(
    () => chapters.filter((c) => Boolean(offlineChapters[c.id])).length,
    [chapters, offlineChapters],
  );

  const handleJumpToChapterOne = () => {
    setChapterQuery('');
    if (sortDesc) {
      setSortDesc(false);
      window.setTimeout(() => {
        firstChapterRowRef.current?.scrollIntoView({behavior: 'smooth', block: 'center'});
      }, 60);
    } else {
      firstChapterRowRef.current?.scrollIntoView({behavior: 'smooth', block: 'center'});
    }
  };

  const handleDownloadAll = async () => {
    if (downloadingAll || !sortedChapters.length) return;
    setDownloadingAll(true);
    try {
      const targets = sortedChapters.filter((c) => !offlineChapters[c.id]).slice(0, 10);
      for (const ch of targets) {
        await downloadChapter(series, ch);
      }
    } finally {
      setDownloadingAll(false);
    }
  };

  return (
    <motion.div
      initial={{opacity: 0}}
      animate={{opacity: 1}}
      exit={{opacity: 0}}
      transition={MAC_BACKDROP_TRANSITION}
      className="fixed inset-0 z-40 flex items-end sm:items-center justify-center bg-black/75 backdrop-blur-md"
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
            <CoverImage
              src={series.coverUrl}
              alt={displayTitle}
              priority
              className="aspect-[3/4] w-36 sm:w-44 rounded-2xl border border-white/12 shadow-[0_18px_36px_rgba(0,0,0,0.75)] mx-auto sm:mx-0"
            />

            <div className="flex flex-col">
              <h2 className="text-2xl font-bold tracking-tight text-[#F5F7FA]">{displayTitle}</h2>
              {secondaryTitle && (
                <p className="mt-1 text-xs text-[#64748B]">{secondaryTitle}</p>
              )}
              <p className="mt-1.5 text-sm text-[#94A3B8]">
                {series.author}
                {series.artist && series.artist !== series.author ? ` · Art: ${series.artist}` : ''}
                {series.year ? ` · ${series.year}` : ''}
              </p>

              {/* Unboxed Genre Metadata */}
              <p className="mt-2 text-xs text-[#64748B]">{series.genres.join(' · ')}</p>

              <p className="mt-4 text-sm leading-relaxed text-[#CBD5E1]">{series.synopsis}</p>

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
                  className="liquid-glass-accent inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl px-5 text-sm font-semibold text-white disabled:opacity-40 whitespace-nowrap"
                >
                  <Play className="h-4 w-4 fill-current" />
                  <span>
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
                  className={`inline-flex min-h-[44px] items-center gap-2 rounded-xl border px-4 text-sm font-medium transition-colors whitespace-nowrap ${
                    inLibrary
                      ? 'border-white/25 bg-white/14 text-white'
                      : 'border-white/12 bg-white/[0.04] text-[#F4F4F5] hover:bg-white/[0.09]'
                  }`}
                >
                  {inLibrary ? (
                    <BookmarkCheck className="h-4 w-4" />
                  ) : (
                    <Bookmark className="h-4 w-4" />
                  )}
                  <span>{inLibrary ? 'In Library' : 'Add to Library'}</span>
                </motion.button>

                <button
                  type="button"
                  onClick={() => void toggleFavorite(series)}
                  aria-label="Toggle favorite"
                  className={`flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl border transition-colors ${
                    libEntry?.isFavorite
                      ? 'border-white/30 bg-white/16 text-white'
                      : 'border-white/12 bg-white/[0.04] text-[#A1A1AA] hover:text-white'
                  }`}
                >
                  <Heart className={`h-4 w-4 ${libEntry?.isFavorite ? 'fill-current' : ''}`} />
                </button>

                <button
                  type="button"
                  onClick={() => void toggleSeriesAlerts(series)}
                  aria-label="Toggle new chapter release alerts"
                  className={`flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl border transition-colors ${
                    libEntry?.notificationsEnabled
                      ? 'border-white/25 bg-white/14 text-white'
                      : 'border-white/12 bg-white/[0.04] text-[#A1A1AA] hover:text-white'
                  }`}
                >
                  {libEntry?.notificationsEnabled ? (
                    <Bell className="h-4 w-4" />
                  ) : (
                    <BellOff className="h-4 w-4" />
                  )}
                </button>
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
                        className={`min-h-[36px] rounded-xl px-3 text-xs font-medium transition-colors whitespace-nowrap ${
                          libEntry?.shelf === s.value
                            ? 'bg-white text-black'
                            : 'bg-white/[0.05] text-[#94A3B8] hover:text-white'
                        }`}
                      >
                        {s.label}
                      </button>
                    ))}
                  </div>

                  <label className="inline-flex min-h-[36px] items-center gap-1.5 rounded-xl border border-white/10 bg-white/[0.05] px-2.5 text-xs text-[#CBD5E1]">
                    <Star
                      className={`h-3.5 w-3.5 ${
                        (libEntry?.rating ?? 0) > 0
                          ? 'text-white fill-white'
                          : 'text-[#71717A]'
                      }`}
                    />
                    <select
                      aria-label="My score out of 10"
                      value={libEntry?.rating ?? 0}
                      onChange={(e) => void setSeriesRating(series, Number(e.target.value))}
                      className="bg-transparent font-mono text-xs text-[#F5F7FA] focus:outline-none cursor-pointer"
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
            </div>
          </div>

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
                    className={`inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border px-3 text-xs font-medium transition-colors whitespace-nowrap ${
                      showScanlatorManager || selectedScanlator || hiddenByBlockCount > 0
                        ? 'border-white/25 bg-white/14 text-white'
                        : 'border-white/12 bg-white/[0.04] text-[#D4D4D8] hover:text-white'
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
                    className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-white/12 bg-white/[0.04] px-3 text-xs font-medium text-[#D4D4D8] hover:text-white transition-colors whitespace-nowrap"
                  >
                    <ArrowDownToLine className="h-3.5 w-3.5 text-[#E4E4E7]" />
                    <span>Ch. {earliestChapter.number}</span>
                  </button>
                )}
                <button
                  type="button"
                  disabled={downloadingAll || !sortedChapters.length}
                  onClick={() => void handleDownloadAll()}
                  className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-white/12 bg-white/[0.04] px-3.5 text-xs font-medium text-[#F4F4F5] hover:bg-white/[0.09] disabled:opacity-40 transition-colors whitespace-nowrap"
                >
                  <Download className="h-3.5 w-3.5 text-[#E4E4E7]" />
                  <span>{downloadingAll ? 'Downloading...' : 'Download Offline'}</span>
                </button>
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
                                  ? 'bg-white/16 text-white'
                                  : 'bg-white/[0.05] text-[#A1A1AA] hover:text-white'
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
                const isRead = libEntry?.readChapterIds.includes(ch.id) ?? false;
                const isCurrent = libEntry?.lastChapterId === ch.id;
                const isFirstChapter = earliestChapter?.id === ch.id;
                const offlineMeta = offlineChapters[ch.id];
                const prog = downloadProgress[ch.id];

                return (
                  <div
                    key={ch.id}
                    ref={isFirstChapter ? firstChapterRowRef : undefined}
                    className="flex min-h-[60px] items-center justify-between gap-3 py-2.5"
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
                      <div className="flex items-center gap-2">
                        <span
                          className={`liquid-hover-glow font-mono text-sm font-semibold tabular-nums ${
                            isCurrent
                              ? 'text-white'
                              : isRead
                                ? 'text-[#71717A]'
                                : 'text-[#E4E4E7] group-hover:text-white'
                          }`}
                        >
                          Ch. {ch.number}
                        </span>
                        <span
                          className={`truncate text-sm ${
                            isRead ? 'text-[#71717A]' : 'text-[#D4D4D8]'
                          }`}
                        >
                          {ch.title}
                        </span>
                      </div>
                      <p className="mt-0.5 truncate text-xs text-[#71717A]">
                        {new Date(ch.publishedAt).toLocaleDateString(undefined, {
                          month: 'short',
                          day: 'numeric',
                          year: 'numeric',
                        })}
                        {ch.pageCount ? ` · ${ch.pageCount} pages` : ''}
                        {ch.scanlator ? ` · ${ch.scanlator}` : ''}
                        {offlineMeta ? ` · Offline (${formatBytes(offlineMeta.byteSize)})` : ''}
                        {isCurrent && libEntry?.totalPages
                          ? ` · Page ${libEntry.lastPage + 1}/${libEntry.totalPages}`
                          : ''}
                      </p>
                    </button>

                    <div className="flex items-center gap-1 shrink-0">
                      {prog ? (
                        <span className="font-mono text-xs text-[#E4E4E7] tabular-nums px-2">
                          {prog.current}/{prog.total}
                        </span>
                      ) : offlineMeta ? (
                        <button
                          type="button"
                          onClick={() => void removeDownloadedChapter(ch.id)}
                          aria-label={`Remove offline chapter ${ch.number}`}
                          className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl text-[#E4E4E7] hover:bg-white/12 hover:text-white transition-colors"
                          title="Downloaded (tap to remove)"
                        >
                          <Check className="h-4 w-4 group-hover:hidden" />
                          <Trash2 className="h-3.5 w-3.5 ml-0.5 opacity-70" />
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => void downloadChapter(series, ch)}
                          aria-label={`Download chapter ${ch.number} offline`}
                          className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl text-[#94A3B8] hover:bg-white/8 hover:text-white transition-colors"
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
    </motion.div>
  );
};
