import React, {useEffect, useMemo, useRef, useState} from 'react';
import {AnimatePresence, motion} from 'motion/react';
import {
  ChevronDown,
  Compass,
  FileArchive,
  FolderOpen,
  HardDrive,
  Play,
  Trash2,
  Wifi,
  WifiOff,
} from 'lucide-react';
import {CoverImage} from '../components/CoverImage';
import {useApp} from '../context/AppContext';
import {useOnlineStatus} from '../hooks/usePWAInstall';
import {
  deleteLocalPack,
  formatBytes,
  listLocalPacks,
  type LocalPackRecord,
} from '../services/offlineStore';
import {getDisplayTitle, getSecondaryTitle} from '../services/sourceRegistry';
import type {OfflineChapterMeta} from '../types/reader';

interface DownloadsViewProps {
  onOpenOfflineChapter: (meta: OfflineChapterMeta) => void;
  onOpenLocalPack: (pack: LocalPackRecord) => void;
  onNavigateDiscover: () => void;
  onNavigateSources: () => void;
}

interface GroupedDownloadSeries {
  seriesId: string;
  sourceId: string;
  title: string;
  englishTitle?: string;
  originalTitle?: string;
  author: string;
  format: 'manhwa' | 'manga';
  coverSrc: string;
  totalBytes: number;
  latestDownloadAt: number;
  chapters: OfflineChapterMeta[];
}

export const DownloadsView: React.FC<DownloadsViewProps> = ({
  onOpenOfflineChapter,
  onOpenLocalPack,
  onNavigateDiscover,
  onNavigateSources,
}) => {
  const {
    library,
    offlineChapters,
    downloadProgress,
    settings,
    removeDownloadedChapter,
    clearOfflineDownloads,
    importComicArchive,
    notify,
  } = useApp();
  const isOnline = useOnlineStatus();

  const [expandedSeries, setExpandedSeries] = useState<Record<string, boolean>>({});
  const [confirmClear, setConfirmClear] = useState(false);
  const [localPacks, setLocalPacks] = useState<LocalPackRecord[]>([]);
  const [packCoverUrls, setPackCoverUrls] = useState<Record<string, string>>({});
  const [importingArchive, setImportingArchive] = useState(false);
  const archiveInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    let active = true;
    const createdUrls: string[] = [];

    void listLocalPacks().then((packs) => {
      if (!active) return;
      setLocalPacks(packs);
      const urls: Record<string, string> = {};
      for (const pack of packs) {
        if (pack.blobs?.[0]) {
          const url = URL.createObjectURL(pack.blobs[0]);
          urls[pack.id] = url;
          createdUrls.push(url);
        }
      }
      setPackCoverUrls(urls);
    });

    return () => {
      active = false;
      for (const u of createdUrls) URL.revokeObjectURL(u);
    };
  }, []);

  const offlineList = useMemo(() => Object.values(offlineChapters), [offlineChapters]);

  const groupedSeries = useMemo<GroupedDownloadSeries[]>(() => {
    const map = new Map<string, GroupedDownloadSeries>();

    for (const ch of offlineList) {
      const lib = library[ch.seriesId];
      const existing = map.get(ch.seriesId);
      const coverSrc = ch.coverDataUrl || lib?.coverUrl || ch.coverUrl || '';

      if (existing) {
        existing.chapters.push(ch);
        existing.totalBytes += ch.byteSize;
        if (ch.downloadedAt > existing.latestDownloadAt) {
          existing.latestDownloadAt = ch.downloadedAt;
        }
        if (!existing.coverSrc && coverSrc) {
          existing.coverSrc = coverSrc;
        }
      } else {
        map.set(ch.seriesId, {
          seriesId: ch.seriesId,
          sourceId: ch.sourceId,
          title: lib?.title || ch.seriesTitle,
          englishTitle: lib?.englishTitle || ch.seriesEnglishTitle,
          originalTitle: lib?.originalTitle || ch.seriesOriginalTitle,
          author: lib?.author || ch.author || '',
          format: lib?.format || ch.format || 'manhwa',
          coverSrc,
          totalBytes: ch.byteSize,
          latestDownloadAt: ch.downloadedAt,
          chapters: [ch],
        });
      }
    }

    const list = Array.from(map.values());
    for (const group of list) {
      group.chapters.sort((a, b) => {
        const na = parseFloat(a.chapterNumber);
        const nb = parseFloat(b.chapterNumber);
        if (!Number.isNaN(na) && !Number.isNaN(nb)) return na - nb;
        return a.chapterNumber.localeCompare(b.chapterNumber);
      });
    }
    list.sort((a, b) => b.latestDownloadAt - a.latestDownloadAt);
    return list;
  }, [offlineList, library]);

  const totalBytes = useMemo(() => {
    const chBytes = offlineList.reduce((acc, c) => acc + c.byteSize, 0);
    const packBytes = localPacks.reduce((acc, p) => acc + p.byteSize, 0);
    return chBytes + packBytes;
  }, [offlineList, localPacks]);

  const activeDownloads = Object.entries(downloadProgress);

  const handleDeleteLocalPack = async (id: string) => {
    await deleteLocalPack(id);
    setLocalPacks((prev) => prev.filter((p) => p.id !== id));
    notify('Removed local pack.');
  };

  const handleArchiveSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    e.target.value = '';
    if (files.length === 0) return;
    setImportingArchive(true);
    try {
      for (const file of files) {
        try {
          const {pack} = await importComicArchive(file);
          setLocalPacks((prev) => [pack, ...prev]);
          if (pack.blobs[0]) {
            const url = URL.createObjectURL(pack.blobs[0]);
            setPackCoverUrls((prev) => ({...prev, [pack.id]: url}));
          }
        } catch (err) {
          notify(
            err instanceof Error ? `${file.name}: ${err.message}` : `Failed to import ${file.name}.`,
            'error',
          );
        }
      }
    } finally {
      setImportingArchive(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Offline Storage & Connection Summary */}
      <section className="liquid-glass rounded-3xl p-5 sm:p-6">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              {isOnline ? (
                <Wifi className="h-4 w-4 text-[#E4E4E7]" />
              ) : (
                <WifiOff className="h-4 w-4 text-[#A1A1AA]" />
              )}
              <h2 className="text-base font-semibold text-[#F5F7FA]">
                {isOnline ? 'Ready for Offline Reading' : 'Offline Mode Active'}
              </h2>
            </div>
            <p className="text-xs text-[#94A3B8]">
              {isOnline
                ? 'Everything listed here is stored locally in your browser and opens instantly without internet.'
                : 'You are offline. Tap any downloaded chapter below to read directly from device storage.'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3 shrink-0">
            <div className="liquid-glass-subtle flex items-center gap-4 rounded-2xl px-4 py-2.5">
              <div>
                <p className="text-[11px] text-[#64748B]">Chapters</p>
                <p className="font-mono text-sm font-semibold text-[#F5F7FA] tabular-nums">
                  {offlineList.length + localPacks.length}
                </p>
              </div>
              <div className="h-6 w-px bg-white/8" />
              <div>
                <p className="text-[11px] text-[#64748B]">Storage</p>
                <p className="font-mono text-sm font-semibold text-[#F5F7FA] tabular-nums">
                  {formatBytes(totalBytes)}
                </p>
              </div>
            </div>

            <input
              ref={archiveInputRef}
              type="file"
              accept=".cbz,.zip,application/zip,application/x-cbz"
              multiple
              onChange={(e) => void handleArchiveSelected(e)}
              className="hidden"
            />
            <button
              type="button"
              disabled={importingArchive}
              onClick={() => archiveInputRef.current?.click()}
              className="liquid-glass-subtle inline-flex min-h-[42px] items-center gap-1.5 rounded-xl px-3.5 text-xs font-semibold text-[#F4F4F5] hover:bg-white/12 disabled:opacity-50 transition-colors whitespace-nowrap"
            >
              <FileArchive className="h-3.5 w-3.5 text-[#E4E4E7]" />
              <span className="liquid-btn-glow">
                {importingArchive ? 'Importing...' : 'Import .CBZ / .ZIP'}
              </span>
            </button>

            {offlineList.length > 0 && (
              confirmClear ? (
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      void clearOfflineDownloads();
                      setConfirmClear(false);
                    }}
                    className="min-h-[42px] rounded-xl bg-white text-black px-3.5 text-xs font-semibold hover:bg-zinc-200 transition-colors whitespace-nowrap"
                  >
                    Confirm Clear
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmClear(false)}
                    className="liquid-glass-subtle min-h-[42px] rounded-xl px-3 text-xs font-medium text-[#A1A1AA] hover:text-white transition-colors"
                  >
                    Cancel
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmClear(true)}
                  className="liquid-glass-subtle min-h-[42px] rounded-xl px-3.5 text-xs font-medium text-[#D4D4D8] hover:bg-white/12 hover:text-white transition-colors whitespace-nowrap"
                >
                  Clear All
                </button>
              )
            )}
          </div>
        </div>

        {/* Active Download Queue Progress */}
        {activeDownloads.length > 0 && (
          <div className="mt-4 border-t border-white/8 pt-4 space-y-2">
            <p className="text-xs font-medium text-[#D4D4D8]">
              Downloading {activeDownloads.length}{' '}
              {activeDownloads.length === 1 ? 'chapter' : 'chapters'}...
            </p>
            {activeDownloads.map(([chId, prog]) => {
              const pct = Math.min(100, Math.round((prog.current / Math.max(1, prog.total)) * 100));
              return (
                <div key={chId} className="space-y-1">
                  <div className="flex items-center justify-between font-mono text-[11px] text-[#94A3B8] tabular-nums">
                    <span className="truncate">Saving pages to device...</span>
                    <span>
                      {prog.current}/{prog.total} ({pct}%)
                    </span>
                  </div>
                  <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/10">
                    <div
                      className="liquid-prism-fill h-full rounded-full transition-all duration-200"
                      style={{width: `${pct}%`}}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Downloaded Series List */}
      {groupedSeries.length === 0 && localPacks.length === 0 ? (
        <section className="liquid-glass rounded-3xl px-6 py-14 text-center">
          <HardDrive className="mx-auto h-7 w-7 text-[#64748B]" />
          <h3 className="mt-3 text-base font-semibold text-[#F5F7FA]">No offline downloads yet</h3>
          <p className="mx-auto mt-1.5 max-w-md text-sm text-[#94A3B8] leading-relaxed">
            Open any manga or manhwa from Discover and tap the download button on chapters you want to keep on this device. They will appear here even with no internet connection.
          </p>
          <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
            {isOnline && (
              <button
                type="button"
                onClick={onNavigateDiscover}
                className="liquid-glass-accent inline-flex min-h-[44px] items-center gap-2 rounded-xl px-5 text-sm font-semibold text-white transition-all active:scale-[0.98]"
              >
                <Compass className="h-4 w-4" />
                <span>Browse Discover</span>
              </button>
            )}
            <button
              type="button"
              onClick={onNavigateSources}
              className="liquid-glass-subtle inline-flex min-h-[44px] items-center gap-2 rounded-xl px-5 text-sm font-medium text-[#F5F7FA] hover:bg-white/[0.08] transition-colors"
            >
              <FolderOpen className="h-4 w-4 text-[#D4D4D8]" />
              <span>Import Local Files</span>
            </button>
          </div>
        </section>
      ) : (
        <div className="space-y-4">
          {groupedSeries.map((group) => {
            const displayTitle = getDisplayTitle(group, settings.preferEnglishTitles);
            const secondaryTitle = getSecondaryTitle(group, settings.preferEnglishTitles);
            const lib = library[group.seriesId];
            const resumeTarget =
              (lib?.lastChapterId
                ? group.chapters.find((c) => c.chapterId === lib.lastChapterId)
                : undefined) ?? group.chapters[0];
            const isExpanded = expandedSeries[group.seriesId] ?? group.chapters.length <= 5;

            return (
              <article
                key={group.seriesId}
                className="liquid-hover-group liquid-glass overflow-hidden rounded-3xl"
              >
                <div className="p-4 sm:p-5 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                  <div className="flex items-center gap-4 min-w-0">
                    <div className="h-20 w-14 shrink-0 overflow-hidden rounded-xl border border-white/12 bg-black/40 shadow-md">
                      <CoverImage src={group.coverSrc} alt={displayTitle} className="h-full w-full" />
                    </div>

                    <div className="min-w-0">
                      <h3 className="liquid-hover-glow truncate text-base font-semibold text-[#F5F7FA]">
                        {displayTitle}
                      </h3>
                      {secondaryTitle && (
                        <p className="truncate text-xs text-[#64748B]">{secondaryTitle}</p>
                      )}
                      <p className="mt-1 text-xs text-[#94A3B8] font-mono tabular-nums">
                        {group.format === 'manhwa' ? 'Manhwa' : 'Manga'} ·{' '}
                        {group.chapters.length}{' '}
                        {group.chapters.length === 1 ? 'chapter' : 'chapters'} ·{' '}
                        {formatBytes(group.totalBytes)}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => onOpenOfflineChapter(resumeTarget)}
                      className="liquid-glass-accent inline-flex min-h-[44px] flex-1 sm:flex-initial items-center justify-center gap-2 rounded-xl px-4 text-xs font-semibold text-white transition-all active:scale-[0.98] whitespace-nowrap"
                    >
                      <Play className="h-3.5 w-3.5 fill-current" />
                      <span>Read Ch. {resumeTarget.chapterNumber}</span>
                    </button>

                    <button
                      type="button"
                      onClick={() =>
                        setExpandedSeries((prev) => ({
                          ...prev,
                          [group.seriesId]: !isExpanded,
                        }))
                      }
                      aria-label={isExpanded ? 'Hide downloaded chapters' : 'Show downloaded chapters'}
                      className="liquid-glass-subtle flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl text-[#94A3B8] hover:text-white transition-colors"
                    >
                      <ChevronDown
                        className={`h-4 w-4 transition-transform duration-300 ${
                          isExpanded ? 'rotate-180' : ''
                        }`}
                      />
                    </button>
                  </div>
                </div>

                <AnimatePresence initial={false}>
                  {isExpanded && (
                    <motion.div
                      initial={{height: 0, opacity: 0}}
                      animate={{height: 'auto', opacity: 1}}
                      exit={{height: 0, opacity: 0}}
                      transition={{duration: 0.24, ease: [0.22, 1, 0.36, 1]}}
                      className="overflow-hidden border-t border-white/10 bg-black/35"
                    >
                      <div className="divide-y divide-white/6 px-4 sm:px-5">
                        {group.chapters.map((ch) => {
                          const isRead = lib?.readChapterIds.includes(ch.chapterId) ?? false;
                          const isCurrent = lib?.lastChapterId === ch.chapterId;

                          return (
                            <div
                              key={ch.chapterId}
                              className="flex min-h-[56px] items-center justify-between gap-3 py-2"
                            >
                              <button
                                type="button"
                                onClick={() => onOpenOfflineChapter(ch)}
                                className="flex min-w-0 flex-1 flex-col text-left py-1 group"
                              >
                                <div className="flex items-center gap-2">
                                  <span
                                    className={`font-mono text-sm font-semibold tabular-nums ${
                                      isCurrent
                                        ? 'text-white'
                                        : isRead
                                          ? 'text-[#71717A]'
                                          : 'text-[#E4E4E7] group-hover:text-white'
                                    }`}
                                  >
                                    Ch. {ch.chapterNumber}
                                  </span>
                                  <span
                                    className={`truncate text-sm ${
                                      isRead ? 'text-[#71717A]' : 'text-[#D4D4D8]'
                                    }`}
                                  >
                                    {ch.chapterTitle}
                                  </span>
                                </div>
                                <p className="font-mono text-[11px] text-[#71717A] tabular-nums">
                                  {ch.pageCount} pages · {formatBytes(ch.byteSize)} · Saved offline
                                </p>
                              </button>

                              <div className="flex items-center gap-1 shrink-0">
                                <button
                                  type="button"
                                  onClick={() => onOpenOfflineChapter(ch)}
                                  className="liquid-glass-subtle inline-flex min-h-[38px] items-center gap-1 rounded-lg px-3 text-xs font-medium text-[#D4D4D8] hover:bg-white/15 hover:text-white transition-colors"
                                >
                                  <Play className="h-3 w-3 fill-current" />
                                  <span>Read</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => void removeDownloadedChapter(ch.chapterId)}
                                  aria-label={`Delete downloaded chapter ${ch.chapterNumber}`}
                                  className="flex min-h-[40px] min-w-[40px] items-center justify-center rounded-xl text-[#71717A] hover:bg-white/10 hover:text-white transition-colors"
                                >
                                  <Trash2 className="h-4 w-4" />
                                </button>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </motion.div>
                  )}
                </AnimatePresence>
              </article>
            );
          })}

          {/* Local Imported Device Packs */}
          {localPacks.length > 0 && (
            <section className="liquid-glass rounded-3xl p-4 sm:p-5 space-y-3">
              <div className="flex items-center justify-between border-b border-white/10 pb-2.5">
                <h3 className="text-sm font-semibold text-[#F5F7FA]">Local Device Imports</h3>
                <span className="font-mono text-xs text-[#64748B] tabular-nums">
                  {localPacks.length} {localPacks.length === 1 ? 'pack' : 'packs'}
                </span>
              </div>

              <div className="divide-y divide-white/8">
                {localPacks.map((pack) => (
                  <div
                    key={pack.id}
                    className="flex items-center justify-between gap-3 py-3 first:pt-1 last:pb-1"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="h-14 w-10 shrink-0 overflow-hidden rounded-lg border border-white/12 bg-black/40">
                        <CoverImage
                          src={packCoverUrls[pack.id] || ''}
                          alt={pack.title}
                          className="h-full w-full"
                        />
                      </div>
                      <div className="min-w-0">
                        <p className="truncate text-sm font-semibold text-[#F5F7FA]">{pack.title}</p>
                        <p className="font-mono text-xs text-[#94A3B8] tabular-nums">
                          Ch. {pack.chapterNumber} · {pack.blobs.length} pages ·{' '}
                          {formatBytes(pack.byteSize)}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => onOpenLocalPack(pack)}
                        className="liquid-glass-accent inline-flex min-h-[40px] items-center gap-1.5 rounded-xl px-3.5 text-xs font-semibold text-white transition-all active:scale-[0.98]"
                      >
                        <Play className="h-3.5 w-3.5 fill-current" />
                        <span>Read</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDeleteLocalPack(pack.id)}
                        aria-label={`Delete local pack ${pack.title}`}
                        className="flex min-h-[40px] min-w-[40px] items-center justify-center rounded-xl text-[#71717A] hover:bg-white/10 hover:text-white transition-colors"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </section>
          )}
        </div>
      )}
    </div>
  );
};
